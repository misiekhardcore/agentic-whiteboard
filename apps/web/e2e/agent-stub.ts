import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import type { AgentThread } from "@v2/contracts";
import { createDatabase } from "@v2/db";
import { authorizeServiceRequest } from "@v2/http";

import { STUB_INPUT_TOKENS, STUB_OUTPUT_TOKENS } from "./agent-usage";

const port = Number(process.env.E2E_AGENT_PORT ?? "3200");
const databaseUrl = process.env.DATABASE_URL;
const canvasUrl = (process.env.CANVAS_SERVICE_INTERNAL_URL ?? "http://127.0.0.1:3104").replace(
  /\/+$/,
  "",
);
const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";
const channelSecret = process.env.AGENT_SERVICE_SECRET ?? "development-only-agent-secret";

type RunRow = {
  conversation_id: string;
  workspace_id: string | null;
  organization_id: string;
  member_id: string;
  requested_by_user_id: string;
};

type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  parts: { type: "text"; text: string }[];
};

const transcripts = new Map<string, StoredMessage[]>();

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
      `select ar.conversation_id, ar.workspace_id, m.organization_id, ar.member_id,
              ar.requested_by_user_id
         from "agent_run" ar
         join "member" m on m.id = ar.member_id
        where ar.id = $1`,
      [runId],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new Error(`The run ${runId} does not exist.`);
    }
    return row;
  } finally {
    await pool.end();
  }
}

async function finishRun(runId: string): Promise<void> {
  if (databaseUrl === undefined) throw new Error("The stub needs DATABASE_URL.");

  const { pool } = createDatabase(databaseUrl);

  try {
    await pool.query(
      `update "agent_run"
          set status = 'idle', input_tokens = $2, output_tokens = $3, updated_at = now()
        where id = $1`,
      [runId, STUB_INPUT_TOKENS, STUB_OUTPUT_TOKENS],
    );
  } finally {
    await pool.end();
  }
}

async function createOnCanvas(runId: string, text: string): Promise<ApplyAnswer | null> {
  const run = await runOf(runId);
  const workspaceId = run.workspace_id;
  if (workspaceId === null) return null;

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
        organizationId: run.organization_id,
        requestedByUserId: run.requested_by_user_id,
        memberId: run.member_id,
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

async function writeTurn(
  response: ServerResponse,
  answer: ApplyAnswer | null,
  reply: string,
): Promise<void> {
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-vercel-ai-ui-message-stream": "v1",
  });

  const send = (chunk: unknown): void => {
    response.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };

  send({ type: "start" });
  send({ type: "start-step" });
  send({ type: "text-start", id: "text-1" });
  for (const chunk of reply.match(/\S+\s*/g) ?? []) {
    send({ type: "text-delta", id: "text-1", delta: chunk });
    await sleep(150);
  }
  send({ type: "text-end", id: "text-1" });

  if (answer !== null) {
    const toolCallId = "call-e2e";
    const action = answer.action;

    send({
      type: "tool-input-available",
      toolCallId,
      toolName: "canvas.create",
      input: { shapes: [{ type: "geo", text: "e2e" }] },
    });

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
  }

  send({ type: "finish-step" });
  send({ type: "finish" });
  response.write("data: [DONE]\n\n");
  response.end();
}

const LOG = process.env.E2E_AGENT_STUB_LOG ?? "/tmp/e2e-agent-stub.log";

function log(line: string): void {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
  } catch (error) {
    process.stderr.write(`e2e agent stub could not log: ${String(error)}\n`);
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  log(`${request.method ?? "?"} ${url.pathname}`);

  if (
    !authorizeServiceRequest({
      authorization: request.headers.authorization ?? null,
      secret: channelSecret,
    })
  ) {
    sendJson(response, 401, { error: "Unauthorized." });
    return;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, { status: "ok", service: "e2e-agent-stub" });
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith("/threads/")) {
    const conversationId = decodeURIComponent(url.pathname.slice("/threads/".length));
    const thread: AgentThread = {
      runId: null,
      messages: transcripts.get(conversationId) ?? [],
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
          const run = await runOf(runId);
          const reply = `Stub agent: ${text}`;
          const messages = transcripts.get(run.conversation_id) ?? [];
          messages.push(
            { id: `user-${runId}`, role: "user", parts: [{ type: "text", text }] },
            {
              id: `assistant-${runId}`,
              role: "assistant",
              parts: [{ type: "text", text: reply }],
            },
          );
          transcripts.set(run.conversation_id, messages);

          const answer = await createOnCanvas(runId, text);
          await finishRun(runId);
          log(`turn ${runId}: mode ${answer?.mode ?? "chat"}`);
          await writeTurn(response, answer, reply);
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
