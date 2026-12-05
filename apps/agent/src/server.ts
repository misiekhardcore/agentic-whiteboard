import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type { WorkspaceReader } from "@v2/capabilities";
import { isApprovalDecision } from "@v2/contracts";
import type { AgentApprovalView, AgentRunStatus, AgentThread } from "@v2/contracts";
import { createAgentStore, createDatabase, createWorkspaceStore } from "@v2/db";
import type { AgentRun, AgentStores } from "@v2/db";
import { readJson as readJsonBody, sendJson as sendJsonResponse } from "@v2/http";
import { createRoomClient, serviceFromEnvironment } from "@v2/room-client";
import { createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import type { UIMessageChunk } from "ai";

import { createApprovalStore, declineMessage } from "./agent/approvals";
import type { ApprovalStore } from "./agent/approvals";
import { createPostgresCheckpointer, databaseUrlFromEnvironment } from "./agent/checkpoint";
import { readCheckpoint, resumeAgentTurn, runAgentTurn } from "./agent/graph";
import type { AgentGraphDependencies, AgentOutcome, AuthorityCheck, Usage } from "./agent/graph";
import { toUiMessages } from "./agent/messages";
import { modelFromEnvironment } from "./agent/model";
import { agentWorkspaces, createToolCatalog } from "./agent/tools";
import type { AgentRunContext, ToolCatalog } from "./agent/tools";

export const HEALTH_PATH = "/health";

const LEASE_SECONDS = 30;
const HEARTBEAT_INTERVAL_MS = 10_000;
const REAP_INTERVAL_MS = 30_000;
// A run the web app has opened carries no lease until this service claims it,
// so a reap with no window would retire the very turn the request just brought.
const REAP_GRACE_SECONDS = 60;

export type AgentServerOptions = {
  store?: AgentStores;
  model?: BaseChatModel | null;
  catalog?: ToolCatalog;
  /** The workspace port; production builds it over the same pool as the store. */
  workspaces?: WorkspaceReader;
  checkpointer?: BaseCheckpointSaver;
  now?: () => Date;
  newId?: () => string;
  heartbeatIntervalMs?: number;
  reapIntervalMs?: number;
  leaseSeconds?: number;
};

type Resolved = {
  store: AgentStores;
  model: BaseChatModel | null;
  catalog: ToolCatalog;
  approvals: ApprovalStore;
  checkpointer: BaseCheckpointSaver | null;
  now: () => Date;
  newId: () => string;
};

/** A run's answers are private to it, so every one is `no-store`. */
function sendJson(response: ServerResponse, status: number, body: unknown): void {
  sendJsonResponse(response, status, body, { "cache-control": "no-store" });
}

/** A malformed or oversized turn body is a refusal the route reports, not a throw. */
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

/**
 * The model and its dialect live behind this boundary; the web app only proxies
 * the AI SDK UI message stream. The run row, not the request body, says who the
 * run acts for.
 */
export function createAgentServer(options: AgentServerOptions = {}): Server {
  let resolved: Resolved | null = null;

  function dependencies(): Resolved {
    if (resolved !== null) return resolved;

    let databaseUrl: string | undefined;
    if (options.store === undefined) {
      databaseUrl = databaseUrlFromEnvironment();
      if (databaseUrl === undefined || databaseUrl.length === 0) {
        throw new Error("DATABASE_URL is not set. Set it to a PostgreSQL connection string.");
      }
    }

    // A production process opens one pool and every store shares it; the test
    // store owns no connection at all.
    const databaseHandle =
      options.store === undefined ? createDatabase(databaseUrl as string) : undefined;
    const store = options.store ?? createAgentStore(databaseHandle!);

    /**
     * The agent reaches the same room services the app writes through: the
     * workspace row is read from the workspace store, and the rooms are the
     * servers' own doors.
     */
    function workspaces(): WorkspaceReader {
      if (options.workspaces !== undefined) return options.workspaces;

      if (databaseHandle === undefined) {
        return agentWorkspaces({
          findById: (id) => store.findWorkspace(id),
          setArchived: () =>
            Promise.reject(new Error("workspace.setArchived was not expected in this test")),
        });
      }

      const workspaceStore = createWorkspaceStore(databaseHandle);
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
        setArchived: (input) => workspaceStore.setArchived(input),
      });
    }

    const catalog =
      options.catalog ??
      createToolCatalog({
        workspaces: workspaces(),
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
      });

    const now = options.now ?? (() => new Date());
    const newId = options.newId ?? (() => crypto.randomUUID());

    resolved = {
      store,
      model: options.model !== undefined ? options.model : modelFromEnvironment(),
      catalog,
      approvals: createApprovalStore(store, { newId, now }),
      checkpointer:
        options.checkpointer ??
        (options.store === undefined ? createPostgresCheckpointer(databaseUrl!) : null),
      now,
      newId,
    };

    // Any process may retire a run whose lease expired; a rolling deploy leaves
    // rows behind that an in-process registry could never notice.
    const reaper = setInterval(() => {
      void resolved?.store.reapExpired(resolved.now(), REAP_GRACE_SECONDS).catch(() => undefined);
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

  /**
   * Claims the run's lease, holds its heartbeat and advances the graph once.
   * A new turn and a resumed approval differ only in the graph step they run,
   * so the lease, the stop signal and the terminal write live here once.
   */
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
        // The person's stop is written by whichever process received it; this
        // heartbeat is what cancels the in-flight model call within one tick.
        if (!alive) controller.abort();
      })().catch(() => undefined);
    }, options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    try {
      return await step({
        model: deps.model as BaseChatModel,
        catalog: deps.catalog,
        authority: authorityFor(deps, run.id),
        approvals: deps.approvals,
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
            (graph) => runAgentTurn(graph, text),
          );
          await closeRun(deps, run, outcome);
        } catch (error) {
          const current = await deps.store.getRun(run.id);

          if (error instanceof Error && error.message === "busy") {
            writer.write({ type: "error", errorText: "This run is already being answered." });
            return;
          }

          if (current !== null && current.status !== "running") {
            // A stop or a lost membership ended the run; the row already says
            // so and the cancellation is the expected outcome.
            return;
          }

          await closeRun(deps, run, { status: "failed", reason: "service-error" });
          writer.write({
            type: "error",
            errorText:
              error instanceof Error ? error.message : "The run failed before it finished.",
          });
        }
      },
    });

    void pipeUIMessageStreamToResponse({ response, stream });
  }

  /**
   * Answers one parked card. The row is decided with one conditional update, so
   * two people answering at once produce exactly one commit; the graph is then
   * resumed from the checkpoint it suspended, whichever process holds it.
   */
  async function answerApproval(
    request: IncomingMessage,
    response: ServerResponse,
    approvalId: string,
  ): Promise<void> {
    const body = await readJson(request);
    const decidedByUserId =
      isRecord(body) && typeof body.decidedByUserId === "string" && body.decidedByUserId.length > 0
        ? body.decidedByUserId
        : null;

    if (decidedByUserId === null || !isApprovalDecision(body)) {
      sendJson(response, 400, {
        error: "An answer needs a decision — approve, reject or revise — and who gave it.",
      });
      return;
    }

    const deps = dependencies();
    const approval = await deps.store.getApproval(approvalId);
    if (approval === null) {
      sendJson(response, 404, { error: "That approval could not be found." });
      return;
    }

    if (approval.requestedByUserId !== decidedByUserId) {
      sendJson(response, 403, { error: "Only the person this card was shown to can answer it." });
      return;
    }

    if (approval.status !== "pending") {
      sendJson(response, 409, { status: approval.status });
      return;
    }

    const now = deps.now();
    if (approval.expiresAt.getTime() <= now.getTime()) {
      await deps.store.decideApproval({
        id: approval.id,
        runId: approval.runId,
        conversationId: approval.conversationId,
        status: "expired",
        decidedByUserId: null,
        now,
      });
      sendJson(response, 409, { status: "expired" });
      return;
    }

    const run = await deps.store.getRun(approval.runId);
    if (run === null) {
      sendJson(response, 404, { error: "That approval's run could not be found." });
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

    // The graph's two-replan budget, read before this answer is recorded: a
    // decline that carries a note is a revise, and twice is the disagreement.
    const priorRevisions =
      body.decision === "revise" ? await deps.approvals.revisions(run.conversationId) : 0;

    const decided = await deps.store.decideApproval({
      id: approval.id,
      runId: run.id,
      conversationId: run.conversationId,
      status: body.decision === "approve" ? "approved" : "rejected",
      decidedByUserId,
      note: body.note ?? null,
      now,
    });

    if (decided.state !== "decided") {
      sendJson(response, 409, { status: "already-answered" });
      return;
    }

    if (deps.model === null || deps.checkpointer === null) {
      sendJson(response, 503, {
        error: "The agent's model is not configured for this deployment.",
      });
      return;
    }

    // The conversation may have moved on to another turn while the card waited;
    // only a run that is still the parked one can be reopened.
    const reopened = await deps.store.reopenRun(run.id, now).catch(() => null);
    if (reopened === null) {
      sendJson(response, 409, { status: run.status });
      return;
    }

    // What the model reads on a decline. The middleware answers the call with
    // this message, so the product's wording and the two-replan budget live here
    // rather than in a graph node that no longer exists.
    const message =
      body.decision === "approve"
        ? undefined
        : declineMessage({
            card: approval.card,
            decision: body.decision,
            note: body.note ?? null,
            priorRevisions,
          });

    const answer = {
      toolCallId: approval.toolCallId,
      decision: body.decision,
      message,
      decidedByUserId,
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
      // A resume that fails is a support ticket unless the cause is recorded;
      // the row says the run failed, and this says why.
      console.error("[agent] approval resume failed", error);
      await closeRun(deps, reopened, { status: "failed", reason: "service-error" });
      sendJson(response, 500, { error: "The approval could not be resumed." });
      return;
    }

    await closeRun(deps, reopened, outcome);
    sendJson(response, 200, { status: outcome.status });
  }

  async function readThread(response: ServerResponse, conversationId: string): Promise<void> {
    const deps = dependencies();
    const run = await deps.store.latestRun(conversationId);
    const status: AgentRunStatus = run?.status ?? "idle";

    let messages: AgentThread["messages"] = [];

    if (deps.model !== null && deps.checkpointer !== null && run !== null) {
      const history = await readCheckpoint({
        model: deps.model,
        catalog: deps.catalog,
        authority: { check: () => Promise.resolve({ ok: true }) },
        approvals: deps.approvals,
        checkpointer: deps.checkpointer,
        run: contextOf(run),
      });
      messages = toUiMessages(history);
    }

    const pending =
      run === null ? [] : await deps.store.pendingApprovals(conversationId, deps.now());
    const approvals: AgentApprovalView[] = await Promise.all(
      pending.map(async (approval) => ({
        ...approval,
        canDecide: run === null ? false : await deps.catalog.canDecide(approval, contextOf(run)),
      })),
    );

    sendJson(response, 200, {
      runId: run?.id ?? null,
      messages,
      status,
      abortReason: run?.abortReason ?? null,
      approvals,
    } satisfies AgentThread);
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
    const url = new URL(request.url ?? "/", "http://agent.local");
    const thread = /^\/threads\/([^/]+)$/.exec(url.pathname);
    const stop = /^\/runs\/([^/]+)\/stop$/.exec(url.pathname);
    const approval = /^\/approvals\/([^/]+)\/decision$/.exec(url.pathname);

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

      if (request.method === "GET" && thread !== null) {
        await readThread(response, decodeURIComponent(thread[1] ?? ""));
        return;
      }

      if (request.method === "POST" && stop !== null) {
        await stopRun(response, decodeURIComponent(stop[1] ?? ""));
        return;
      }

      if (request.method === "POST" && approval !== null) {
        await answerApproval(request, response, decodeURIComponent(approval[1] ?? ""));
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    })();

    void route.catch((error: unknown) => {
      // An answered 500 must leave a trace: a turn that fails silently is a
      // support ticket nobody can act on.
      console.error("[agent] request failed", error);
      if (response.headersSent) {
        if (!response.writableEnded) response.end();
        return;
      }
      sendJson(response, 500, { error: "The agent service failed." });
    });
  });
}
