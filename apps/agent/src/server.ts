import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { AgentRunStatus, AgentUiEvent } from "@v2/contracts";
import { createAgentStore } from "@v2/db";
import type { AgentStores } from "@v2/db";

import { createDocRoomOwner, docServiceFromEnvironment } from "./agent/doc-room";
import { runAgentTurn, uiMessagesFromState } from "./agent/graph";
import type { AgentRunContext, ModelPort, RunPersistence, ToolPort } from "./agent/graph";
import { modelFromEnvironment } from "./agent/openai";
import { agentWorkspaces, createAgentTools } from "./agent/tools";

export const HEALTH_PATH = "/health";

/** How long a run's lease survives without a heartbeat. */
const TURN_LEASE_SECONDS = 30;
/** How often a live run renews its lease. */
const HEARTBEAT_INTERVAL_MS = 10_000;
/** How often any process retires runs whose lease expired. */
const REAP_INTERVAL_MS = 30_000;

const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

export type AgentServerOptions = {
  store?: AgentStores;
  model?: ModelPort | null;
  tools?: ToolPort;
  now?: () => Date;
  newId?: () => string;
};

type Resolved = {
  store: AgentStores;
  model: ModelPort | null;
  tools: ToolPort;
  now: () => Date;
  newId: () => string;
};

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  return url === undefined || url.length === 0 ? LOCAL_DATABASE_URL : url;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  response.end(payload);
}

function writeEvent(response: ServerResponse, event: AgentUiEvent): void {
  if (response.writableEnded || response.destroyed) return;

  try {
    response.write(`data: ${JSON.stringify(event)}\n\n`);
  } catch {
    // The person closed the tab. The run continues and checkpoints its work;
    // the socket was never the thing that kept it alive.
  }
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

/**
 * The agent service. The model and its dialect live behind this boundary; the
 * web app only speaks the shared streaming protocol. The run row, not the
 * request body, says who the run acts for.
 */
export function createAgentServer(options: AgentServerOptions = {}): Server {
  let resolved: Resolved | null = null;

  function dependencies(): Resolved {
    if (resolved !== null) return resolved;

    const store = options.store ?? createAgentStore(databaseUrl());
    const workspaces = agentWorkspaces((id) => store.findWorkspace(id));
    const now = options.now ?? (() => new Date());
    const newId = options.newId ?? (() => crypto.randomUUID());

    resolved = {
      store,
      model: options.model !== undefined ? options.model : modelFromEnvironment(),
      tools:
        options.tools ??
        createAgentTools({ workspaces, rooms: createDocRoomOwner(docServiceFromEnvironment()) }),
      now,
      newId,
    };

    // Any process may retire a run whose lease expired; a rolling deploy leaves
    // rows behind that an in-process registry could never notice.
    const reaper = setInterval(() => {
      void resolved?.store.reapExpired(now()).catch(() => undefined);
    }, REAP_INTERVAL_MS);
    reaper.unref();

    return resolved;
  }

  async function startTurn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    if (!isRecord(body) || typeof body.runId !== "string" || typeof body.text !== "string") {
      sendJson(response, 400, { error: "A turn needs a run id and its message text." });
      return;
    }

    if (body.text.trim().length === 0 || body.text.length > 32_000) {
      sendJson(response, 400, { error: "The message must be between 1 and 32000 characters." });
      return;
    }

    const deps = dependencies();
    await deps.store.reapExpired(deps.now());

    const run = await deps.store.getRun(body.runId);
    if (run === null) {
      sendJson(response, 404, { error: "That run could not be found." });
      return;
    }

    if (run.status !== "running") {
      sendJson(response, 409, { status: run.status });
      return;
    }

    if (deps.model === null) {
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

    if (
      !(await deps.store.claimLease({
        runId: run.id,
        holder: `agent-${process.pid}-${deps.newId()}`,
        now: deps.now(),
        ttlSeconds: TURN_LEASE_SECONDS,
      }))
    ) {
      sendJson(response, 409, { status: "running" });
      return;
    }

    const holder = run.leaseHolder;
    const runContext: AgentRunContext = {
      runId: run.id,
      conversationId: run.conversationId,
      messageId: run.messageId,
      workspaceId: run.workspaceId,
      accountId: run.accountId,
      requestedByUserId: run.requestedByUserId,
    };

    // Read once more: the lease now names this process.
    const claimed = await deps.store.getRun(run.id);
    const leaseHolder = claimed?.leaseHolder ?? holder ?? "";

    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
    });
    response.flushHeaders();
    response.on("error", () => undefined);

    const heartbeat = setInterval(() => {
      void deps.store
        .heartbeat({
          runId: run.id,
          holder: leaseHolder,
          now: deps.now(),
          ttlSeconds: TURN_LEASE_SECONDS,
        })
        .catch(() => undefined);
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    const persistence: RunPersistence = {
      loadCheckpoint: async (conversationId) => {
        const checkpoint = await deps.store.latestCheckpoint(conversationId);
        return checkpoint === null
          ? null
          : {
              checkpointId: checkpoint.checkpointId,
              step: checkpoint.step,
              state: checkpoint.state,
            };
      },
      appendCheckpoint: async (input) => {
        await deps.store.appendCheckpoint({ ...input, now: deps.now() });
      },
      checkAuthority: async () => {
        const current = await deps.store.getRun(run.id);
        if (current === null) {
          return { ok: false, status: "aborted", reason: "run-missing" };
        }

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
      finish: async (_context, status, reason) => {
        await deps.store.finishRun({ runId: run.id, status, reason, now: deps.now() });
      },
    };

    try {
      await runAgentTurn(
        {
          model: deps.model,
          tools: deps.tools,
          persistence,
          emit: (event) => writeEvent(response, event),
          newId: deps.newId,
        },
        runContext,
        body.text,
      );
    } catch {
      await deps.store.finishRun({
        runId: run.id,
        status: "failed",
        reason: "service-error",
        now: deps.now(),
      });
      writeEvent(response, { type: "error", errorText: "The run failed before it finished." });
      writeEvent(response, { type: "finish", status: "failed", reason: "service-error" });
    } finally {
      clearInterval(heartbeat);
      await deps.store.releaseLease(run.id, leaseHolder).catch(() => undefined);
    }

    if (!response.writableEnded && !response.destroyed) {
      response.write("data: [DONE]\n\n");
      response.end();
    }
  }

  async function readThread(response: ServerResponse, conversationId: string): Promise<void> {
    const deps = dependencies();
    const checkpoint = await deps.store.latestCheckpoint(conversationId);
    const run = await deps.store.latestRun(conversationId);
    const status: AgentRunStatus = run?.status ?? "idle";

    sendJson(response, 200, {
      runId: run?.id ?? null,
      messages: uiMessagesFromState(checkpoint?.state),
      status,
      abortReason: run?.abortReason ?? null,
    });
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
