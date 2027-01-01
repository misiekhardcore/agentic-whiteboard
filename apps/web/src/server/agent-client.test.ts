import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  answerApproval,
  deleteAgentThread,
  forkThread,
  readAgentThread,
  rewindThread,
  stopAgentRun,
  streamAgentTurn,
} from "./agent-client";

type Seen = { method: string; path: string; authorization: string | null; body: unknown };

const seen: Seen[] = [];
let respond: (response: ServerResponse) => void;
let server: Server;
let agentUrl: string;

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) throw new Error("The fixture read a non-buffer chunk.");
    chunks.push(chunk);
  }
  if (chunks.length === 0) return null;

  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body;
  } catch {
    return null;
  }
}

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The fixture did not bind a TCP port.");
  }
  return address.port;
}

beforeAll(async () => {
  server = createServer((request, response) => {
    void (async () => {
      seen.push({
        method: request.method ?? "",
        path: request.url ?? "",
        authorization: request.headers.authorization ?? null,
        body: await readBody(request),
      });
      respond(response);
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  agentUrl = `http://127.0.0.1:${portOf(server)}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen.length = 0;
  process.env.AGENT_URL = agentUrl;
  process.env.AGENT_SERVICE_SECRET = "test-channel-secret";
  respond = (response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
  };
});

describe("the agent client", () => {
  it("calls rewind with the service bearer and the encoded thread id", async () => {
    const result = await rewindThread("thread 1", "m-1");

    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([
      {
        method: "POST",
        path: "/threads/thread%201/rewind",
        authorization: "Bearer test-channel-secret",
        body: { messageId: "m-1" },
      },
    ]);
  });

  it("returns the shared refusal outcome when rewind is refused", async () => {
    respond = (response) => {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "busy", error: "The agent is busy." }));
    };

    await expect(rewindThread("thread-1", "m-1")).resolves.toEqual({
      ok: false,
      status: 409,
      code: "busy",
      error: "The agent is busy.",
    });
  });

  it("reads a thread and returns its refusal outcome", async () => {
    const thread = { runId: "run-1", messages: [], status: "idle", abortReason: null };
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(thread));
    };

    await expect(readAgentThread("thread-1")).resolves.toEqual({ ok: true, thread });
    expect(seen[0]).toMatchObject({ method: "GET", path: "/threads/thread-1" });

    respond = (response) => {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "not-found", error: "That chat could not be found." }));
    };

    await expect(readAgentThread("thread-1")).resolves.toEqual({
      ok: false,
      status: 404,
      code: "not-found",
      error: "That chat could not be found.",
    });
  });

  it("answers an approval and returns the run status", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "idle" }));
    };

    await expect(
      answerApproval({
        runId: "run-1",
        toolCallId: "call-1",
        decidedByUserId: "user-ada",
        decision: "approve",
      }),
    ).resolves.toEqual({ ok: true, status: "idle" });
    expect(seen[0]).toEqual({
      method: "POST",
      path: "/approvals/decision",
      authorization: "Bearer test-channel-secret",
      body: {
        runId: "run-1",
        toolCallId: "call-1",
        decidedByUserId: "user-ada",
        decision: "approve",
      },
    });
  });

  it("keeps the approval fallback sentence when the refusal names no error", async () => {
    respond = (response) => {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "already-answered" }));
    };

    await expect(
      answerApproval({
        runId: "run-1",
        toolCallId: "call-1",
        decidedByUserId: "user-ada",
        decision: "approve",
      }),
    ).resolves.toEqual({
      ok: false,
      status: 409,
      error: "This approval could not be answered.",
    });
  });

  it("refuses an approval answer that names no run status", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({}));
    };

    await expect(
      answerApproval({
        runId: "run-1",
        toolCallId: "call-1",
        decidedByUserId: "user-ada",
        decision: "approve",
      }),
    ).resolves.toEqual({
      ok: false,
      status: 502,
      error: "The agent service answered the approval without a run status.",
    });
  });

  it("stops a run and falls back to stopped when the body has no status", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "stopped" }));
    };

    await expect(stopAgentRun("run-1")).resolves.toEqual({ ok: true, status: "stopped" });
    expect(seen[0]).toMatchObject({ method: "POST", path: "/runs/run-1/stop" });

    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({}));
    };

    await expect(stopAgentRun("run-1")).resolves.toEqual({ ok: true, status: "stopped" });
  });

  it("forks a thread and falls back to a fresh title when the body has none", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ title: "Branch" }));
    };

    await expect(
      forkThread({ newThreadId: "new-1", sourceThreadId: "thread-1", messageId: "m-1" }),
    ).resolves.toEqual({ ok: true, title: "Branch" });
    expect(seen[0]).toEqual({
      method: "POST",
      path: "/threads/new-1/fork",
      authorization: "Bearer test-channel-secret",
      body: { sourceThreadId: "thread-1", messageId: "m-1" },
    });

    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({}));
    };

    await expect(
      forkThread({ newThreadId: "new-1", sourceThreadId: "thread-1", messageId: "m-1" }),
    ).resolves.toEqual({ ok: true, title: "New chat" });
  });

  it("returns the shared refusal outcome when a fork is refused", async () => {
    respond = (response) => {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(JSON.stringify({ code: "unfinished", error: "The turn is still running." }));
    };

    await expect(
      forkThread({ newThreadId: "new-1", sourceThreadId: "thread-1", messageId: "m-1" }),
    ).resolves.toEqual({
      ok: false,
      status: 409,
      code: "unfinished",
      error: "The turn is still running.",
    });
  });

  it("deletes a thread through the typed client", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ deleted: true, threadId: "thread-1" }));
    };

    await expect(deleteAgentThread("thread-1")).resolves.toEqual({ ok: true });
    expect(seen[0]).toMatchObject({
      method: "DELETE",
      path: "/threads/thread-1",
      authorization: "Bearer test-channel-secret",
    });
  });

  it("returns the shared refusal outcome when a delete is refused", async () => {
    respond = (response) => {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "That chat could not be found." }));
    };

    await expect(deleteAgentThread("thread-1")).resolves.toEqual({
      ok: false,
      status: 404,
      error: "That chat could not be found.",
    });
  });

  it("streams a turn through and keeps its stream headers", async () => {
    respond = (response) => {
      response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "x-vercel-ai-ui-message-stream": "v1",
      });
      response.end("data: {}\n\n");
    };

    const response = await streamAgentTurn({ runId: "run-1", text: "Hello.", retry: true });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    await expect(response.text()).resolves.toBe("data: {}\n\n");
    expect(seen[0]).toEqual({
      method: "POST",
      path: "/turns",
      authorization: "Bearer test-channel-secret",
      body: { runId: "run-1", text: "Hello.", retry: true },
    });
  });
});
