import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type { AgentRunStatus, AgentThread } from "@v2/contracts";
import { createAgentStore } from "@v2/db";
import type { AgentRun, AgentStores } from "@v2/db";
import { readJson as readJsonBody, sendJson as sendJsonResponse } from "@v2/http";
import { createRoomClient, serviceFromEnvironment } from "@v2/room-client";
import { createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import type { UIMessageChunk } from "ai";

import { createPostgresCheckpointer, databaseUrlFromEnvironment } from "./agent/checkpoint";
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

export type AgentServerOptions = {
  store?: AgentStores;
  model?: BaseChatModel | null;
  catalog?: ToolCatalog;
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
    const store = options.store ?? createAgentStore(databaseUrl as string);
    const catalog =
      options.catalog ??
      createToolCatalog({
        workspaces: agentWorkspaces((id) => store.findWorkspace(id)),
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

    resolved = {
      store,
      model: options.model !== undefined ? options.model : modelFromEnvironment(),
      catalog,
      checkpointer:
        options.checkpointer ??
        (options.store === undefined ? createPostgresCheckpointer(databaseUrl!) : null),
      now: options.now ?? (() => new Date()),
      newId: options.newId ?? (() => crypto.randomUUID()),
    };

    // Any process may retire a run whose lease expired; a rolling deploy leaves
    // rows behind that an in-process registry could never notice.
    const reaper = setInterval(() => {
      void resolved?.store.reapExpired(resolved.now(), REAP_GRACE_SECONDS).catch(() => undefined);
    }, options.reapIntervalMs ?? REAP_INTERVAL_MS);
    reaper.unref();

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
          writer.write({
            type: "error",
            errorText:
              error instanceof Error ? error.message : "The run failed before it finished.",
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

  return createServer((request, response) => {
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
}
