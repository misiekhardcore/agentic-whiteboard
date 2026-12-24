import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { decideApproval, forwardTurn } from "./agent-runs";
import type { SessionActor } from "./identity/types";

type Seen = { method: string; path: string; authorization: string | null; body: unknown };

const seen: Seen[] = [];
let respond: (response: ServerResponse, request: IncomingMessage) => void;
let server: Server;
let agentUrl: string;

const session: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
  role: null,
};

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
      respond(response, request);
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
    response.end(JSON.stringify({ status: "idle" }));
  };
});

describe("answering a parked card from the app", () => {
  it("posts the person's answer and their id to the agent's decision endpoint", async () => {
    const answer = await decideApproval(
      session,
      { runId: "run-1", toolCallId: "call-1" },
      { decision: "approve" },
    );

    expect(answer).toEqual({ state: "answered", runStatus: "idle" });
    expect(seen).toEqual([
      {
        method: "POST",
        path: "/approvals/decision",
        authorization: "Bearer test-channel-secret",
        body: {
          runId: "run-1",
          toolCallId: "call-1",
          decision: "approve",
          decidedByUserId: "user-ada",
        },
      },
    ]);
  });

  it("carries a revision's note without losing who is answering", async () => {
    const answer = await decideApproval(
      session,
      { runId: "run-1", toolCallId: "call 2" },
      { decision: "revise", note: "Use the shorter title." },
    );

    expect(answer.state).toBe("answered");
    expect(seen[0]).toMatchObject({
      path: "/approvals/decision",
      body: {
        runId: "run-1",
        toolCallId: "call 2",
        decision: "revise",
        note: "Use the shorter title.",
        decidedByUserId: "user-ada",
      },
    });
  });

  it("passes a refusal through with its status and sentence", async () => {
    respond = (response) => {
      response.writeHead(403, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ error: "Only the person this card was shown to can answer it." }),
      );
    };

    await expect(
      decideApproval(session, { runId: "run-1", toolCallId: "call-1" }, { decision: "approve" }),
    ).resolves.toEqual({
      state: "refused",
      httpStatus: 403,
      message: "Only the person this card was shown to can answer it.",
    });
  });

  it("keeps a stale answer's 409 and changes nothing", async () => {
    respond = (response) => {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "already-answered" }));
    };

    const answer = await decideApproval(
      session,
      { runId: "run-1", toolCallId: "call-1" },
      { decision: "approve" },
    );

    expect(answer).toMatchObject({ state: "refused", httpStatus: 409 });
  });

  it("refuses an answer that names no run status", async () => {
    respond = (response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({}));
    };

    await expect(
      decideApproval(session, { runId: "run-1", toolCallId: "call-1" }, { decision: "approve" }),
    ).resolves.toMatchObject({ state: "refused", httpStatus: 502 });
  });

  it("answers 502 when the agent cannot be reached", async () => {
    process.env.AGENT_URL = "http://127.0.0.1:1";

    const answer = await decideApproval(
      session,
      { runId: "run-1", toolCallId: "call-1" },
      { decision: "approve" },
    );

    expect(answer).toMatchObject({ state: "refused", httpStatus: 502 });
    expect(seen).toEqual([]);
  });
});

describe("forwarding a turn stream", () => {
  it("names its run and stops the server run when the browser cancels", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let streamed: ServerResponse | undefined;

    respond = (response, request) => {
      if (request.url === "/turns") {
        response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
        response.write("data: {}\n\n");
        streamed = response;
        return;
      }

      if (request.url === "/runs/run-1/stop") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ status: "stopped" }));
        return;
      }

      response.writeHead(404);
      response.end();
    };

    try {
      const turn = await forwardTurn("run-1", "Hello.", false, session);
      expect(turn.status).toBe(200);
      expect(turn.headers.get("x-agent-run-id")).toBe("run-1");

      const reader = turn.body?.getReader();
      if (reader === undefined) throw new Error("expected a stream");
      await reader.cancel();

      await vi.waitFor(() => {
        expect(seen).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ method: "POST", path: "/runs/run-1/stop" }),
          ]),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      streamed?.end();
      errors.mockRestore();
    }
  });
});
