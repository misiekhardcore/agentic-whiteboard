import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type { AgentRunStatus, AgentThread } from "@v2/contracts";
import { createAgentStore } from "@v2/db";
import type { AgentRun, AgentStores } from "@v2/db";
import { createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import type { UIMessageChunk } from "ai";

import { createPostgresCheckpointer, databaseUrlFromEnvironment } from "./agent/checkpoint";
import { createDocRoomOwner, docServiceFromEnvironment } from "./agent/doc-room";
import { readCheckpoint, runAgentTurn } from "./agent/graph";
import type { AgentOutcome, AuthorityCheck, Usage } from "./agent/graph";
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

/** Internal bearer token for authenticated server endpoints. Set via env.AGENT_BEARER_TOKEN. */
const BEARER_TOKEN = process.env.AGENT_BEARER_TOKEN;

export type AgentServerOptions = {
  store?: AgentStores;
  model?: BaseChatModel | null;
  catalog?: ToolCatalog;
  checkpointer?: BaseCheckpointSaver;
  now?: () => Date;
  newId?: () => string;
  heartbeatIntervalMs?: number;
  reapIntervalMs?: number;
  reapGraceSeconds?: number;
  leaseSeconds?: number;
};

type Resolved = {
  store: AgentStores;
  model: BaseChatModel | null;
  catalog: ToolCatalog;
  checkpointer: BaseCheckpointSaver | null;
  now: () => Date;
  newId: () => string;
};

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  response.end(payload);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.byteLength;
    if (size > 64 * 1024) return null;
    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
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

    const databaseUrl = databaseUrlFromEnvironment();
    const store = options.store ?? createAgentStore(databaseUrl);
    const catalog =
      options.catalog ??
      createToolCatalog({
        workspaces: agentWorkspaces((id) => store.findWorkspace(id)),
        rooms: createDocRoomOwner(docServiceFromEnvironment()),
      });

    resolved = {
      store,
      model: options.model !== undefined ? options.model : modelFromEnvironment(),
      catalog,
      checkpointer: options.checkpointer ?? createPostgresCheckpointer(databaseUrl),
      now: options.now ?? (() => new Date()),
      newId: options.newId ?? (() => crypto.randomUUID()),
    };

    return resolved;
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

    const holder = `agent-${process.pid}-${deps.newId()}`;
    const claimed = await deps.store.claimLease({
      runId: run.id,
      holder,
      now: deps.now(),
      ttlSeconds: options.leaseSeconds ?? LEASE_SECONDS,
    });

    if (!claimed) {
      sendJson(response, 409, { status: "running" });
      return;
    }

    const controller = new AbortController();
    const context = contextOf(run);

    const authority: AuthorityCheck = {
      check: async () => {
        const current = await deps.store.getRun(run.id);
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

    let heartbeatFailures = 0;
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
        if (!alive) {
          controller.abort();
          return;
        }
        heartbeatFailures = 0;
      })().catch(() => {
        heartbeatFailures++;
        // Abort after 3 consecutive heartbeat failures, or at the lease deadline
        if (
          heartbeatFailures >= 3 ||
          deps.now().getTime() - run.createdAt.getTime() >=
            (options.leaseSeconds ?? LEASE_SECONDS) * 1000
        ) {
          controller.abort();
        }
      });
    }, options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    const close = async (outcome: AgentOutcome): Promise<void> => {
      await deps.store.finishRun({
        runId: run.id,
        status: outcome.status,
        reason: outcome.reason ?? null,
        now: deps.now(),
      });
    };

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        try {
          const outcome = await runAgentTurn(
            {
              model: deps.model as BaseChatModel,
              catalog: deps.catalog,
              authority,
              checkpointer: deps.checkpointer as BaseCheckpointSaver,
              run: context,
              emit: (chunk: UIMessageChunk) => writer.write(chunk),
              onUsage: (usage: Usage) => {
                void deps.store.addUsage(run.id, usage, deps.now()).catch(() => undefined);
              },
              signal: controller.signal,
              newId: deps.newId,
            },
            text,
          );

          await close(outcome);
        } catch (error) {
          const current = await deps.store.getRun(run.id);

          if (current !== null && current.status !== "running") {
            // A stop or a lost membership ended the run; the row already says
            // so and the cancellation is the expected outcome.
            return;
          }

          await close({ status: "failed", reason: "service-error" });
          // Log the underlying error for operators, but send a generic
          // message to the browser so internals are not exposed.
          console.error("agent run failed", error);
          writer.write({
            type: "error",
            errorText: "The run failed before it finished.",
          });
        } finally {
          clearInterval(heartbeat);
          await deps.store.releaseLease(run.id, holder).catch(() => undefined);
        }
      },
    });

    void pipeUIMessageStreamToResponse({ response, stream });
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
        checkpointer: deps.checkpointer,
        run: contextOf(run),
      });
      messages = toUiMessages(history);
    }

    sendJson(response, 200, {
      runId: run?.id ?? null,
      messages,
      status,
      abortReason: run?.abortReason ?? null,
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

  function authorized(request: IncomingMessage): boolean {
    if (BEARER_TOKEN === undefined || BEARER_TOKEN.length === 0) return true;
    const header = request.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
    return header.slice("Bearer ".length) === BEARER_TOKEN;
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://agent.local");
    const thread = /^\/threads\/([^/]+)$/.exec(url.pathname);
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

      if (!authorized(request)) {
        sendJson(response, 401, { error: "Unauthorized." });
        return;
      }

      if (request.method === "POST" && url.pathname === "/turns") {
        await startTurn(request, response);
        return;
      }

      if (request.method === "GET" && thread !== null) {
        let conversationId: string;
        try {
          conversationId = decodeURIComponent(thread[1] ?? "");
        } catch {
          sendJson(response, 400, { error: "Invalid conversation id." });
          return;
        }
        await readThread(response, conversationId);
        return;
      }

      if (request.method === "POST" && stop !== null) {
        let runId: string;
        try {
          runId = decodeURIComponent(stop[1] ?? "");
        } catch {
          sendJson(response, 400, { error: "Invalid run id." });
          return;
        }
        await stopRun(response, runId);
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    })();

    void route.catch(() => {
      if (response.headersSent) {
        if (!response.writableEnded) response.end();
        return;
      }
      sendJson(response, 500, { error: "The agent service failed." });
    });
  });

  // Start the reaper at listen time, not on the first request.
  server.on("listening", () => {
    const deps = dependencies();
    const reapIntervalMs = options.reapIntervalMs ?? REAP_INTERVAL_MS;
    const reapGraceSeconds = options.reapGraceSeconds ?? REAP_GRACE_SECONDS;
    const reap = setInterval(() => {
      void deps.store.reapExpired(deps.now(), reapGraceSeconds).catch(() => undefined);
    }, reapIntervalMs);
    reap.unref();
    console.log("[agent] reaper started");
  });

  return server;
}
