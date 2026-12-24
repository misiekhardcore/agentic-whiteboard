import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as answerRoute } from "./route";

import type { SessionActor } from "@/src/server/identity/types";

const state = vi.hoisted(() => ({ session: null as SessionActor | null }));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

type Seen = { body: unknown };

const seen: Seen[] = [];
let respond: (response: ServerResponse) => void;
let server: Server;
let agentUrl: string;

const ada: SessionActor = {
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
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return body;
}

function post(body: unknown): Promise<Response> {
  return answerRoute(
    new Request("http://app.test/api/agent/approvals/decision", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const answer = { runId: "run-1", toolCallId: "call-1" };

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
      seen.push({ body: await readBody(request) });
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
  state.session = ada;
  process.env.AGENT_URL = agentUrl;
  process.env.AGENT_SERVICE_SECRET = "test-channel-secret";
  respond = (response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "idle" }));
  };
});

describe("the approval decision route", () => {
  it("refuses a signed-out answer before it reaches the agent", async () => {
    state.session = null;

    const response = await post({ ...answer, decision: "approve" });

    expect(response.status).toBe(401);
    expect(seen).toEqual([]);
  });

  it("refuses an answer that names no parked call, or no valid decision", async () => {
    expect((await post({ decision: "approve" })).status).toBe(400);
    expect((await post({ runId: "run-1", decision: "approve" })).status).toBe(400);
    expect((await post({ ...answer, decision: "maybe" })).status).toBe(400);
    expect((await post({ ...answer, decision: "revise" })).status).toBe(400);
    expect(seen).toEqual([]);
  });

  it("answers as the signed-in person and returns the run's new status", async () => {
    const response = await post({ ...answer, decision: "approve" });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "idle" });
    expect(seen).toEqual([
      {
        body: {
          runId: "run-1",
          toolCallId: "call-1",
          decision: "approve",
          decidedByUserId: "user-ada",
        },
      },
    ]);
  });

  it("passes a stale answer's 409 through", async () => {
    respond = (response) => {
      response.writeHead(409, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "already-answered" }));
    };

    const response = await post({ ...answer, decision: "approve" });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "This approval could not be answered.",
    });
  });

  it("passes a non-requester's refusal through with the agent's sentence", async () => {
    state.session = {
      ...ada,
      actor: {
        memberId: "member-1",
        type: "user",
        userId: "user-mallory",
        organizationId: "user-mallory",
      },
    };
    respond = (response) => {
      response.writeHead(403, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ error: "Only the person this card was shown to can answer it." }),
      );
    };

    const response = await post({ ...answer, decision: "approve" });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "Only the person this card was shown to can answer it.",
    });
    expect(seen).toEqual([
      {
        body: {
          runId: "run-1",
          toolCallId: "call-1",
          decision: "approve",
          decidedByUserId: "user-mallory",
        },
      },
    ]);
  });
});
