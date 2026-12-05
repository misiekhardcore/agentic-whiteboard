import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { AgentThread } from "@v2/contracts";
import { createDatabase } from "@v2/db";

/**
 * A stand-in for the agent service in the end-to-end stack: the panel needs a
 * real AI SDK message stream carrying a real canvas tool result, and a model
 * would make that run nondeterministic and cost credits. This script opens a
 * run's turn, asks the canvas room for one `create` action the way the
 * capability would, and streams the result back.
 *
 * The room still builds the records; only the model is replaced.
 */

const port = Number(process.env.E2E_AGENT_PORT ?? "3200");
const databaseUrl = process.env.DATABASE_URL;
const canvasUrl = (process.env.CANVAS_SERVICE_INTERNAL_URL ?? "http://127.0.0.1:3104").replace(
  /\/+$/,
  "",
);
const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";

type RunRow = {
  workspace_id: string | null;
  account_id: string;
  requested_by_user_id: string;
};

type ApplyAnswer = {
  revision: number;
  applied: number;
  mode: "server" | "client";
  expectedRevision?: number;
  action?: {
    actionId: string;
    shapes: unknown[];
    bindings: unknown[];
    remove: string[];
  };
};

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function readJson(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    request.on("error", reject);
  });
}

async function runOf(runId: string): Promise<RunRow> {
  if (databaseUrl === undefined) throw new Error("The stub needs DATABASE_URL.");

  const { pool } = createDatabase(databaseUrl);

  try {
    const result = await pool.query<RunRow>(
      `select workspace_id, account_id, requested_by_user_id from "agent_run" where id = $1`,
      [runId],
    );
    const row = result.rows[0];
    if (row === undefined || row.workspace_id === null) {
      throw new Error(`The run ${runId} has no workspace.`);
    }
    return row;
  } finally {
    await pool.end();
  }
}

async function createOnCanvas(runId: string, text: string): Promise<ApplyAnswer> {
  const run = await runOf(runId);
  const workspaceId = run.workspace_id as string;

  const response = await fetch(`${canvasUrl}/apply/${encodeURIComponent(workspaceId)}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${canvasSecret}`,
    },
    body: JSON.stringify({
      actor: {
        type: "agent",
        runId,
        accountId: run.account_id,
        requestedByUserId: run.requested_by_user_id,
      },
      idempotencyKey: `${runId}-e2e`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80),
      ops: [
        {
          kind: "create",
          payload: {
            shapes: [
              {
                type: "geo",
                id: `shape:e2e-agent-${Date.now().toString(36)}`,
                x: 80,
                y: 80,
                w: 240,
                h: 120,
                text: text.slice(0, 120),
              },
            ],
          },
        },
      ],
      mode: "auto",
    }),
  });

  if (!response.ok) {
    throw new Error(`the canvas refused the action: ${response.status} ${await response.text()}`);
  }

  return (await response.json()) as ApplyAnswer;
}

/** The AI SDK UI message stream the panel consumes, with one canvas tool call. */
function writeTurn(response: ServerResponse, answer: ApplyAnswer): void {
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-vercel-ai-ui-message-stream": "v1",
  });

  const send = (chunk: unknown): void => {
    response.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };

  const toolCallId = "call-e2e";
  const action = answer.action;

  send({ type: "start" });
  send({ type: "start-step" });
  send({ type: "text-start", id: "text-1" });
  send({ type: "text-delta", id: "text-1", delta: "Adding a card to the canvas." });
  send({ type: "text-end", id: "text-1" });
  send({
    type: "tool-input-available",
    toolCallId,
    toolName: "canvas.create",
    input: { shapes: [{ type: "geo", text: "e2e" }] },
  });

  // A room with no open board applied the action itself; there is nothing for
  // the panel to hand over, so the result never claims client mode.
  send({
    type: "tool-output-available",
    toolCallId,
    output:
      answer.mode === "client" && action !== undefined
        ? {
            revision: `rev-${answer.expectedRevision ?? 0}`,
            applied: 0,
            mode: "client",
            appliedOnBoard: false,
            actionId: action.actionId,
            ackRevision: (answer.expectedRevision ?? 0) + 1,
            records: { shapes: action.shapes, bindings: action.bindings, remove: action.remove },
          }
        : { revision: `rev-${answer.revision}`, applied: answer.applied, mode: "server" },
  });

  send({ type: "finish-step" });
  send({ type: "finish" });
  response.write("data: [DONE]\n\n");
  response.end();
}

const LOG = process.env.E2E_AGENT_STUB_LOG ?? "/tmp/e2e-agent-stub.log";

function log(line: string): void {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // A log is a convenience; the turn must not fail because of it.
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  log(`${request.method ?? "?"} ${url.pathname}`);

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, { status: "ok", service: "e2e-agent-stub" });
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith("/threads/")) {
    // Typed against the real contract: the panel reads this body, so a field
    // added there must be added here too.
    const thread: AgentThread = {
      runId: null,
      messages: [],
      status: "idle",
      abortReason: null,
      approvals: [],
    };
    sendJson(response, 200, thread);
    return;
  }

  if (request.method === "POST" && url.pathname === "/turns") {
    void readJson(request)
      .then(async (body) => {
        if (
          typeof body !== "object" ||
          body === null ||
          typeof (body as { runId?: unknown }).runId !== "string" ||
          typeof (body as { text?: unknown }).text !== "string"
        ) {
          sendJson(response, 400, { error: "A turn needs a run id and text." });
          return;
        }

        const { runId, text } = body as { runId: string; text: string };
        try {
          const answer = await createOnCanvas(runId, text);
          log(`turn ${runId}: mode ${answer.mode}`);
          writeTurn(response, answer);
        } catch (error) {
          log(`turn ${runId} failed: ${error instanceof Error ? error.message : String(error)}`);
          throw error;
        }
      })
      .catch((error: unknown) => {
        if (!response.headersSent) {
          sendJson(response, 500, { error: error instanceof Error ? error.message : "failed" });
        } else {
          response.end();
        }
      });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[e2e-agent-stub] listening on http://127.0.0.1:${String(port)}`);
});
