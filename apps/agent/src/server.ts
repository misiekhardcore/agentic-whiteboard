import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { Overwrite } from "@langchain/langgraph";
import { TOKENS_PER_CREDIT } from "@v2/capabilities";
import type {
  BillingGateway,
  ChatThreadReader,
  ChatThreadRecord,
  WorkspaceReader,
} from "@v2/capabilities";
import { required } from "@v2/config/env/read";
import {
  CHAT_BRANCH_MISSING,
  CHAT_BRANCH_UNFINISHED,
  CHAT_EDIT_BUSY,
  CHAT_EDIT_COPIED,
  CHAT_EDIT_MISSING,
  isApprovalDecision,
  threadTitleFromMessage,
} from "@v2/contracts";
import type { AgentApprovalView, AgentRunStatus, AgentThread, AuditRecorder } from "@v2/contracts";
import {
  createAgentStore,
  createBillingStore,
  createDatabase,
  createThreadStore,
  createWorkspaceStore,
} from "@v2/db";
import type { AgentRun, AgentStores, ThreadRecord, ThreadStores } from "@v2/db";
import {
  authorizeServiceRequest,
  readJson as readJsonBody,
  sendJson as sendJsonResponse,
} from "@v2/http";
import { createRoomClient, serviceFromEnvironment } from "@v2/room-client";
import { createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import type { UIMessageChunk } from "ai";

import { agentBilling } from "./agent/billing";
import { createPostgresCheckpointer } from "./agent/checkpoint";
import {
  createAgentGraph,
  pendingApprovals,
  readCheckpoint,
  resumeAgentTurn,
  runAgentTurn,
} from "./agent/graph";
import type {
  AgentGraphDependencies,
  AgentOutcome,
  AuthorityCheck,
  BudgetCheck,
  Usage,
} from "./agent/graph";
import { branchPrefix, lastHumanText, messageTarget, toUiMessages } from "./agent/messages";
import { modelFromEnvironment } from "./agent/model";
import { isFirstTurn, nameThread, titleModelFromEnvironment } from "./agent/title";
import { agentWorkspaces, createToolCatalog } from "./agent/tools";
import type { AgentRunContext, ToolCatalog } from "./agent/tools";

export const HEALTH_PATH = "/health";

const LEASE_SECONDS = 30;
const HEARTBEAT_INTERVAL_MS = 10_000;
const REAP_INTERVAL_MS = 30_000;
const REAP_GRACE_SECONDS = 60;

export type AgentServerOptions = {
  secret?: string;
  store?: AgentStores;
  model?: BaseChatModel | null;
  titleModel?: BaseChatModel | null;
  catalog?: ToolCatalog;
  workspaces?: WorkspaceReader;
  checkpointer?: BaseCheckpointSaver;
  threads?: ThreadStores;
  now?: () => Date;
  newId?: () => string;
  heartbeatIntervalMs?: number;
  reapIntervalMs?: number;
  leaseSeconds?: number;
};

type Resolved = {
  store: AgentStores;
  model: BaseChatModel | null;
  titleModel: BaseChatModel | null;
  catalog: ToolCatalog;
  checkpointer: BaseCheckpointSaver | null;
  threads: ThreadStores | null;
  now: () => Date;
  newId: () => string;
};

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  sendJsonResponse(response, status, body, { "cache-control": "no-store" });
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  try {
    return await readJsonBody(request, 64 * 1024);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function agentThreadReader(port: ThreadStores): ChatThreadReader {
  const recordOf = (row: ThreadRecord): ChatThreadRecord => ({
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    workspaceId: row.workspaceId,
    workspaceName: row.workspaceName,
    title: row.title,
    branchedFromId: row.branchedFromId,
    branchedFromMessageId: row.branchedFromMessageId,
    archivedAt: row.archivedAt === null ? null : row.archivedAt.toISOString(),
    deletedAt: row.deletedAt === null ? null : row.deletedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

  return {
    findById: async (id) => {
      const row = await port.findById(id);
      return row === null ? null : recordOf(row);
    },
    list: (input) => port.listForUser(input),
    create: async (input) => recordOf(await port.create(input)),
    fork: () => Promise.reject(new Error("chat.thread.branch is answered by the web app")),
    rename: async (input) => recordOf(await port.rename(input.id, input.title)),
    setArchived: async (input) =>
      recordOf(
        await port.setArchived({
          id: input.id,
          archived: input.archived,
          deletedAt: input.deletedAt === null ? null : new Date(input.deletedAt),
        }),
      ),
    remove: (id) => port.remove(id),
  };
}

function contextOf(run: AgentRun): AgentRunContext {
  return {
    runId: run.id,
    conversationId: run.conversationId,
    messageId: run.messageId,
    workspaceId: run.workspaceId,
    accountId: run.accountId,
    requestedByUserId: run.requestedByUserId,
  };
}

const FAILURE_COPY: Record<string, string> = {
  "conversation-too-long":
    "This request is more than the model can take right now: the conversation is long, or the model is close to its per-minute limit. Try again in a minute, or start a new conversation.",
  "step-budget-exhausted": "That took more steps than one turn allows. Try a narrower request.",
  "model-rate-limited": "The model is at its rate limit right now. Try again in a minute.",
  "service-error": "The agent failed before it finished. Try again.",
};

export function failureCopy(reason: string | null | undefined): string {
  if (reason !== null && reason !== undefined && FAILURE_COPY[reason] !== undefined) {
    return FAILURE_COPY[reason];
  }

  return FAILURE_COPY["service-error"] as string;
}

const MEMBERSHIP_LOST = "You no longer have access to this workspace.";

export function createAgentServer(options: AgentServerOptions = {}): Server {
  const secret =
    options.secret ??
    required(
      process.env,
      "AGENT_SERVICE_SECRET",
      "it authenticates the web app's calls to the agent.",
    );

  let resolved: Resolved | null = null;

  function dependencies(): Resolved {
    if (resolved !== null) return resolved;

    let databaseUrl: string | undefined;
    if (options.store === undefined) {
      databaseUrl = required(
        process.env,
        "DATABASE_URL",
        "it holds the agent's runs, threads and checkpoints.",
      );
    }

    const databaseHandle =
      options.store === undefined ? createDatabase(databaseUrl as string) : undefined;
    const store = options.store ?? createAgentStore(databaseHandle!);
    let audit: AuditRecorder | undefined;

    function workspaces(): WorkspaceReader {
      if (options.workspaces !== undefined) return options.workspaces;

      if (databaseHandle === undefined) {
        return agentWorkspaces({
          findById: (id) => store.findWorkspace(id),
          list: () => Promise.reject(new Error("workspace.list needs the database store")),
          countActive: () => Promise.resolve(0),
          createWithinLimit: () =>
            Promise.reject(new Error("workspace.create needs the database store")),
          restoreWithinLimit: () =>
            Promise.reject(new Error("workspace.restore needs the database store")),
          remove: () => Promise.reject(new Error("workspace.delete needs the database store")),
          setArchived: () =>
            Promise.reject(new Error("workspace.setArchived was not expected in this test")),
          move: () => Promise.reject(new Error("workspace.move needs the database store")),
          update: () => Promise.reject(new Error("workspace.update needs the database store")),
        });
      }

      const workspaceStore = createWorkspaceStore(databaseHandle);
      audit = workspaceStore.audit;
      return agentWorkspaces({
        findById: async (id) => {
          const row = await workspaceStore.findById(id);
          return row === null
            ? null
            : {
                id: row.id,
                name: row.name,
                accountId: row.accountId,
                docRoomId: row.docRoomId,
                archived: row.archivedAt !== null,
              };
        },
        list: async (accountId, options) => {
          const rows = await workspaceStore.list(accountId, options);
          return rows.map((row) => ({
            ...row,
            lastActivityAt: row.lastActivityAt.toISOString(),
            archivedAt: row.archivedAt?.toISOString() ?? null,
          }));
        },
        countActive: (accountId) => workspaceStore.countActive(accountId),
        createWithinLimit: (input) => workspaceStore.createWithinLimit(input),
        restoreWithinLimit: (input) => workspaceStore.restoreWithinLimit(input),
        remove: (input) => workspaceStore.remove(input),
        setArchived: (input) => workspaceStore.setArchived(input),
        move: (input) => workspaceStore.move(input),
        update: (input) => workspaceStore.update(input),
      });
    }

    function billing(): BillingGateway | undefined {
      return databaseHandle === undefined
        ? undefined
        : agentBilling(createBillingStore(databaseHandle));
    }

    const now = options.now ?? (() => new Date());
    const newId = options.newId ?? (() => crypto.randomUUID());
    const checkpointer =
      options.checkpointer ??
      (options.store === undefined ? createPostgresCheckpointer(databaseUrl!) : null);
    const threads =
      options.threads ?? (databaseHandle === undefined ? null : createThreadStore(databaseHandle));
    const model = options.model !== undefined ? options.model : modelFromEnvironment();
    const titleModel =
      options.titleModel !== undefined
        ? options.titleModel
        : (titleModelFromEnvironment() ?? model);

    const catalog =
      options.catalog ??
      createToolCatalog({
        workspaces: workspaces(),
        billing: billing(),
        rooms: createRoomClient({
          doc: serviceFromEnvironment(process.env, {
            url: "DOC_SERVICE_URL",
            internalUrl: "DOC_SERVICE_INTERNAL_URL",
            secret: "DOC_SERVICE_SECRET",
          }),
          canvas: serviceFromEnvironment(process.env, {
            url: "CANVAS_SERVICE_URL",
            internalUrl: "CANVAS_SERVICE_INTERNAL_URL",
            secret: "CANVAS_SERVICE_SECRET",
          }),
        }),
        audit,
        threads: threads === null ? undefined : agentThreadReader(threads),
      });

    resolved = {
      store,
      model,
      titleModel,
      catalog,
      checkpointer,
      threads,
      now,
      newId,
    };

    const reaper = setInterval(() => {
      void resolved?.store.reapExpired(resolved.now(), REAP_GRACE_SECONDS).catch(() => undefined);
      void purgeExpiredThreads(resolved).catch(() => undefined);
    }, options.reapIntervalMs ?? REAP_INTERVAL_MS);
    reaper.unref();

    return resolved;
  }

  function authorityFor(deps: Resolved, runId: string): AuthorityCheck {
    return {
      check: async () => {
        const current = await deps.store.getRun(runId);
        if (current === null) return { ok: false, status: "aborted", reason: "run-missing" };
        if (current.status !== "running") {
          return { ok: false, status: "stopped", reason: "stopped-by-person" };
        }

        const valid = await deps.store.actorStillValid({
          userId: current.requestedByUserId,
          accountId: current.accountId,
        });

        return valid
          ? { ok: true }
          : { ok: false, status: "aborted", reason: "membership-removed" };
      },
    };
  }

  function budgetFor(deps: Resolved, runId: string): BudgetCheck {
    return {
      check: async () => {
        const grant = await deps.store.reservationCredits(runId);
        if (grant === null) return { ok: true };

        const current = await deps.store.getRun(runId);
        if (current === null) return { ok: true };

        const spent = current.inputTokens + current.outputTokens;

        return spent >= grant * TOKENS_PER_CREDIT
          ? { ok: false, reason: "out-of-credits" }
          : { ok: true };
      },
    };
  }

  function graphFor(deps: Resolved, run: AgentRun): AgentGraphDependencies {
    return {
      model: deps.model as BaseChatModel,
      catalog: deps.catalog,
      authority: authorityFor(deps, run.id),
      budget: budgetFor(deps, run.id),
      checkpointer: deps.checkpointer as BaseCheckpointSaver,
      run: contextOf(run),
    };
  }

  function graphForThread(
    deps: Resolved,
    conversationId: string,
    workspaceId: string | null = null,
  ): AgentGraphDependencies {
    return {
      model: deps.model as BaseChatModel,
      catalog: deps.catalog,
      authority: { check: () => Promise.resolve({ ok: true }) },
      checkpointer: deps.checkpointer as BaseCheckpointSaver,
      run: {
        runId: "",
        conversationId,
        messageId: "",
        workspaceId,
        accountId: "",
        requestedByUserId: "",
      },
    };
  }

  async function threadMessages(deps: Resolved, threadId: string): Promise<BaseMessage[]> {
    return readCheckpoint(graphForThread(deps, threadId));
  }

  async function nameThreadAfterTurn(deps: Resolved, run: AgentRun): Promise<void> {
    if (deps.threads === null || deps.checkpointer === null || deps.titleModel === null) return;

    const messages = await threadMessages(deps, run.conversationId);
    if (!isFirstTurn(messages)) return;

    await nameThread({
      threadId: run.conversationId,
      messages,
      model: deps.titleModel,
      threads: deps.threads,
    });
  }

  async function forkThread(
    response: ServerResponse,
    newThreadId: string,
    body: unknown,
  ): Promise<void> {
    if (
      !isRecord(body) ||
      typeof body.sourceThreadId !== "string" ||
      typeof body.messageId !== "string"
    ) {
      sendJson(response, 400, { error: "A branch needs the chat and the message it starts at." });
      return;
    }

    if (body.sourceThreadId === newThreadId) {
      sendJson(response, 400, { error: "A chat cannot branch from itself." });
      return;
    }

    const deps = dependencies();
    if (deps.checkpointer === null) {
      sendJson(response, 503, { error: "The transcript store is not configured." });
      return;
    }

    const messages = await threadMessages(deps, body.sourceThreadId);
    const target = messageTarget(messages, body.messageId);
    const prefix = branchPrefix(messages, body.messageId);

    if (target === null || prefix === null) {
      sendJson(response, 404, { code: "missing", error: CHAT_BRANCH_MISSING });
      return;
    }

    const prompt = [...messages.slice(0, target.index + 1)].reverse().find((message) => {
      return message.getType() === "human";
    });
    const promptId = prompt?.id;
    const run =
      promptId === undefined
        ? undefined
        : (await deps.store.runsIn(body.sourceThreadId)).find((one) => one.messageId === promptId);

    if (run !== undefined && (run.status === "running" || run.status === "awaiting_approval")) {
      sendJson(response, 409, { code: "unfinished", error: CHAT_BRANCH_UNFINISHED });
      return;
    }

    const destination = graphForThread(deps, newThreadId);
    await createAgentGraph(destination).updateState(
      { configurable: { thread_id: newThreadId } },
      { messages: new Overwrite(prefix), outcome: null },
    );

    sendJson(response, 200, { title: threadTitleFromMessage(lastHumanText(prefix)) });
  }

  async function rewindThread(
    response: ServerResponse,
    threadId: string,
    body: unknown,
  ): Promise<void> {
    if (!isRecord(body) || typeof body.messageId !== "string") {
      sendJson(response, 400, { error: "An edit needs the message it replaces." });
      return;
    }

    const deps = dependencies();
    if (deps.checkpointer === null) {
      sendJson(response, 503, { error: "The transcript store is not configured." });
      return;
    }

    const latest = await deps.store.latestRun(threadId);
    if (latest !== null && (latest.status === "running" || latest.status === "awaiting_approval")) {
      sendJson(response, 409, { code: "busy", error: CHAT_EDIT_BUSY });
      return;
    }

    const messages = await threadMessages(deps, threadId);
    const target = messageTarget(messages, body.messageId);

    if (target === null) {
      sendJson(response, 404, { code: "missing", error: CHAT_EDIT_MISSING });
      return;
    }

    if (target.role !== "user") {
      sendJson(response, 400, { error: "Only a prompt can be edited." });
      return;
    }

    if (target.copied) {
      sendJson(response, 409, { code: "copied", error: CHAT_EDIT_COPIED });
      return;
    }

    const kept = messages.slice(0, target.index);
    const graph = createAgentGraph(graphForThread(deps, threadId));

    await graph.updateState(
      { configurable: { thread_id: threadId } },
      { messages: new Overwrite(kept), outcome: null },
    );

    sendJson(response, 200, { ok: true });
  }

  async function advance(
    deps: Resolved,
    run: AgentRun,
    emit: (chunk: UIMessageChunk) => void,
    step: (graph: AgentGraphDependencies) => Promise<AgentOutcome>,
  ): Promise<AgentOutcome> {
    const holder = `agent-${process.pid}-${deps.newId()}`;
    const claimed = await deps.store.claimLease({
      runId: run.id,
      holder,
      now: deps.now(),
      ttlSeconds: options.leaseSeconds ?? LEASE_SECONDS,
    });

    if (!claimed) throw new Error("busy");

    const controller = new AbortController();
    const heartbeat = setInterval(() => {
      void (async () => {
        const alive = await deps.store.heartbeat({
          runId: run.id,
          holder,
          now: deps.now(),
          ttlSeconds: options.leaseSeconds ?? LEASE_SECONDS,
        });
        if (!alive) controller.abort();
      })().catch(() => undefined);
    }, options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    try {
      return await step({
        model: deps.model as BaseChatModel,
        catalog: deps.catalog,
        authority: authorityFor(deps, run.id),
        budget: budgetFor(deps, run.id),
        checkpointer: deps.checkpointer as BaseCheckpointSaver,
        run: contextOf(run),
        emit,
        now: deps.now,
        onUsage: (usage: Usage) => {
          void deps.store.addUsage(run.id, usage, deps.now()).catch(() => undefined);
        },
        signal: controller.signal,
        newId: deps.newId,
      });
    } finally {
      clearInterval(heartbeat);
      await deps.store.releaseLease(run.id, holder).catch(() => undefined);
    }
  }

  async function closeRun(deps: Resolved, run: AgentRun, outcome: AgentOutcome): Promise<void> {
    await deps.store.finishRun({
      runId: run.id,
      status: outcome.status,
      reason: outcome.reason ?? null,
      now: deps.now(),
    });
  }

  async function startTurn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    if (!isRecord(body) || typeof body.runId !== "string" || typeof body.text !== "string") {
      sendJson(response, 400, { error: "A turn needs a run id and its message text." });
      return;
    }

    const text = body.text.trim();
    if (text.length === 0 || body.text.length > 32_000) {
      sendJson(response, 400, { error: "The message must be between 1 and 32000 characters." });
      return;
    }

    const retry = body.retry === true;
    const deps = dependencies();
    await deps.store.reapExpired(deps.now(), REAP_GRACE_SECONDS);

    const run = await deps.store.getRun(body.runId);
    if (run === null) {
      sendJson(response, 404, { error: "That run could not be found." });
      return;
    }

    if (run.status !== "running") {
      sendJson(response, 409, { status: run.status });
      return;
    }

    if (deps.model === null || deps.checkpointer === null) {
      await deps.store.finishRun({
        runId: run.id,
        status: "failed",
        reason: "model-not-configured",
        now: deps.now(),
      });
      sendJson(response, 503, {
        error: "The agent's model is not configured for this deployment.",
      });
      return;
    }

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        try {
          const outcome = await advance(
            deps,
            run,
            (chunk) => writer.write(chunk),
            (graph) => runAgentTurn(graph, text, { retry }),
          );
          await closeRun(deps, run, outcome);

          if (outcome.status === "failed") {
            writer.write({ type: "error", errorText: failureCopy(outcome.reason) });
          }

          void nameThreadAfterTurn(deps, run).catch(() => undefined);
        } catch (error) {
          const current = await deps.store.getRun(run.id);

          if (error instanceof Error && error.message === "busy") {
            writer.write({ type: "error", errorText: "This run is already being answered." });
            return;
          }

          if (current !== null && current.status !== "running") {
            return;
          }

          console.error("[agent] turn failed", error);
          await closeRun(deps, run, { status: "failed", reason: "service-error" });
          writer.write({ type: "error", errorText: failureCopy("service-error") });
        }
      },
    });

    void pipeUIMessageStreamToResponse({ response, stream });
  }

  async function answerApproval(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const record = isRecord(body) ? body : {};
    const deciderFromRecord =
      typeof record.decidedByUserId === "string" && record.decidedByUserId.length > 0
        ? record.decidedByUserId
        : null;
    const runId = typeof record.runId === "string" ? record.runId : null;
    const toolCallId = typeof record.toolCallId === "string" ? record.toolCallId : null;
    const decision = isApprovalDecision(body) ? body.decision : null;
    const note = isApprovalDecision(body) ? (body.note ?? null) : null;

    if (
      runId === null ||
      toolCallId === null ||
      decision === null ||
      (decision === "revise" && (note ?? "").trim().length === 0)
    ) {
      sendJson(response, 400, {
        error:
          "An answer needs the run and call it answers, and a decision — approve, reject or revise, with a note to revise.",
      });
      return;
    }

    const deps = dependencies();
    const run = await deps.store.getRun(runId);
    if (run === null) {
      sendJson(response, 404, { error: "That approval's run could not be found." });
      return;
    }

    const decidedByUserId = deciderFromRecord !== null ? deciderFromRecord : run.requestedByUserId;

    if (run.requestedByUserId !== decidedByUserId) {
      sendJson(response, 403, { error: "Only the person this card was shown to can answer it." });
      return;
    }

    if (run.status !== "awaiting_approval") {
      sendJson(response, 409, { status: run.status });
      return;
    }

    const member = await deps.store.actorStillValid({
      userId: decidedByUserId,
      accountId: run.accountId,
    });
    if (!member) {
      sendJson(response, 403, {
        error: "You no longer have access to this run, so the change was not applied.",
      });
      return;
    }

    if (deps.model === null || deps.checkpointer === null) {
      sendJson(response, 503, {
        error: "The agent's model is not configured for this deployment.",
      });
      return;
    }

    const parked = await pendingApprovals(graphFor(deps, run));
    const target = parked.find((call) => call.toolCallId === toolCallId);

    if (target === undefined) {
      sendJson(response, 409, { status: "not-parked" });
      return;
    }

    const now = deps.now();

    const reopened = await deps.store.reopenRun(run.id, now).catch(() => null);
    if (reopened === null) {
      sendJson(response, 409, { status: run.status });
      return;
    }

    const answer = {
      toolCallId: target.toolCallId,
      decision,
      note,
    };
    let outcome: AgentOutcome;
    try {
      outcome = await advance(
        deps,
        reopened,
        () => undefined,
        (graph) => resumeAgentTurn(graph, answer),
      );
    } catch (error) {
      console.error("[agent] approval resume failed", error);
      await closeRun(deps, reopened, { status: "failed", reason: "service-error" });
      sendJson(response, 500, { error: "The approval could not be resumed." });
      return;
    }

    await closeRun(deps, reopened, outcome);
    sendJson(response, 200, { status: outcome.status });
  }

  async function pendingView(
    deps: Resolved,
    run: AgentRun,
    call: {
      toolCallId: string;
      capability: string;
      args: Record<string, unknown>;
      description: string;
    },
  ): Promise<AgentApprovalView> {
    const view = (
      input: unknown,
      description: string,
      unavailableReason: string | null,
    ): AgentApprovalView => ({
      runId: run.id,
      toolCallId: call.toolCallId,
      capability: call.capability,
      input,
      description,
      unavailableReason,
    });

    let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
    try {
      prepared = await deps.catalog.prepare(
        { id: call.toolCallId, name: call.capability, args: call.args },
        contextOf(run),
      );
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "This change cannot be prepared right now.";
      return view(call.args, reason, reason);
    }

    if (prepared.kind === "refused") {
      const output = prepared.result.output as { error?: unknown };
      const reason =
        typeof output.error === "string"
          ? output.error
          : "This change cannot be prepared right now.";
      return view(call.args, reason, reason);
    }

    const member = await deps.store.actorStillValid({
      userId: run.requestedByUserId,
      accountId: run.accountId,
    });
    if (!member) {
      return view(prepared.prepared.args, prepared.prepared.description, MEMBERSHIP_LOST);
    }

    const eligibility = await deps.catalog.availability({
      prepared: prepared.prepared,
      approverUserId: run.requestedByUserId,
      run: contextOf(run),
    });

    return view(
      prepared.prepared.args,
      prepared.prepared.description,
      eligibility.available ? null : eligibility.reason,
    );
  }

  async function readThread(response: ServerResponse, conversationId: string): Promise<void> {
    const deps = dependencies();
    const run = await deps.store.latestRun(conversationId);
    const status: AgentRunStatus = run?.status ?? "idle";

    let messages: AgentThread["messages"] = [];
    let approvals: AgentApprovalView[] = [];

    if (deps.checkpointer !== null) {
      const graph = graphForThread(deps, conversationId);
      messages = toUiMessages(await readCheckpoint(graph));

      if (run !== null && run.status === "awaiting_approval") {
        const parked = await pendingApprovals(graph);
        approvals = await Promise.all(parked.map((call) => pendingView(deps, run, call)));
      }
    }

    sendJson(response, 200, {
      runId: run?.id ?? null,
      messages,
      status,
      abortReason: run?.abortReason ?? null,
      approvals,
    } satisfies AgentThread);
  }

  async function purgeExpiredThreads(deps: Resolved | null): Promise<void> {
    if (deps === null || deps.threads === null) return;

    const due = await deps.threads.expired(deps.now());

    for (const thread of due) {
      try {
        await deps.checkpointer?.deleteThread(thread.id);
        await deps.threads.remove(thread.id);
      } catch (error) {
        void error;
      }
    }
  }

  async function deleteThread(response: ServerResponse, threadId: string): Promise<void> {
    const deps = dependencies();

    if (deps.threads === null) {
      sendJson(response, 503, { error: "The thread store is not configured." });
      return;
    }

    const thread = await deps.threads.findById(threadId);
    if (thread === null) {
      sendJson(response, 404, { error: "That chat could not be found." });
      return;
    }

    try {
      await deps.checkpointer?.deleteThread(thread.id);
      await deps.threads.remove(thread.id);
    } catch (error) {
      void error;
      sendJson(response, 500, {
        error: "The chat could not be deleted. Nothing was removed; try again.",
      });
      return;
    }

    sendJson(response, 200, { deleted: true, threadId: thread.id });
  }

  async function stopRun(response: ServerResponse, runId: string): Promise<void> {
    const deps = dependencies();
    const run = await deps.store.getRun(runId);

    if (run === null) {
      sendJson(response, 404, { error: "That run could not be found." });
      return;
    }

    if (run.status === "running") {
      await deps.store.finishRun({
        runId: run.id,
        status: "stopped",
        reason: "stopped-by-person",
        now: deps.now(),
      });
      sendJson(response, 200, { status: "stopped" });
      return;
    }

    sendJson(response, 200, { status: run.status });
  }

  return createServer((request, response) => {
    if (
      !authorizeServiceRequest({
        authorization: request.headers.authorization ?? null,
        secret,
      })
    ) {
      sendJson(response, 401, { error: "Unauthorized." });
      return;
    }

    const url = new URL(request.url ?? "/", "http://agent.local");
    const thread = /^\/threads\/([^/]+)$/.exec(url.pathname);
    const fork = /^\/threads\/([^/]+)\/fork$/.exec(url.pathname);
    const rewind = /^\/threads\/([^/]+)\/rewind$/.exec(url.pathname);
    const stop = /^\/runs\/([^/]+)\/stop$/.exec(url.pathname);

    const route = (async () => {
      if (request.method === "GET" && url.pathname === HEALTH_PATH) {
        sendJson(response, 200, {
          status: "ok",
          service: "agent",
          uptimeSeconds: Math.round(process.uptime()),
        });
        return;
      }

      if (request.method === "POST" && url.pathname === "/turns") {
        await startTurn(request, response);
        return;
      }

      if (request.method === "POST" && fork !== null) {
        await forkThread(response, decodeURIComponent(fork[1] ?? ""), await readJson(request));
        return;
      }

      if (request.method === "POST" && rewind !== null) {
        await rewindThread(response, decodeURIComponent(rewind[1] ?? ""), await readJson(request));
        return;
      }

      if (request.method === "GET" && thread !== null) {
        await readThread(response, decodeURIComponent(thread[1] ?? ""));
        return;
      }

      if (request.method === "DELETE" && thread !== null) {
        await deleteThread(response, decodeURIComponent(thread[1] ?? ""));
        return;
      }

      if (request.method === "POST" && stop !== null) {
        await stopRun(response, decodeURIComponent(stop[1] ?? ""));
        return;
      }

      if (request.method === "POST" && url.pathname === "/approvals/decision") {
        await answerApproval(request, response);
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    })();

    void route.catch((error: unknown) => {
      console.error("[agent] request failed", error);
      if (response.headersSent) {
        if (!response.writableEnded) response.end();
        return;
      }
      sendJson(response, 500, { error: "The agent service failed." });
    });
  });
}
