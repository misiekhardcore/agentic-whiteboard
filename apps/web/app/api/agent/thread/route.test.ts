import { AGENT_THREAD_SCHEMA_VERSION } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type State = {
  session: SessionActor | null;
  outcome: Record<string, unknown>;
  readWith: string[];
};

const state = vi.hoisted((): State => ({ session: null, outcome: {}, readWith: [] }));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/agent-runs", () => ({
  loadThread: (_session: unknown, threadId: string) => {
    state.readWith.push(threadId);
    return Promise.resolve(state.outcome);
  },
}));

const { GET } = await import("./route");

const ada: SessionActor = {
  actor: { type: "user", userId: "user-ada", accountId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  account: { id: "user-ada", organizationId: null, name: "Ada" },
  role: null,
};

function get(threadId?: string): Promise<Response> {
  const url =
    threadId === undefined
      ? "http://app.test/api/agent/thread"
      : `http://app.test/api/agent/thread?threadId=${encodeURIComponent(threadId)}`;

  return GET(new Request(url));
}

const thread = {
  schemaVersion: AGENT_THREAD_SCHEMA_VERSION,
  runId: null,
  messages: [],
  status: "idle",
  abortReason: null,
  approvals: [],
};

beforeEach(() => {
  state.session = ada;
  state.outcome = { state: "ready", thread };
  state.readWith.length = 0;
});

describe("the thread route", () => {
  it("refuses a signed-out read", async () => {
    state.session = null;

    expect((await get("thread-1")).status).toBe(401);
    expect(state.readWith).toEqual([]);
  });

  it("needs the thread it reads", async () => {
    expect((await get()).status).toBe(400);
    expect(state.readWith).toEqual([]);
  });

  it("reads the named thread from its checkpoint", async () => {
    const response = await get("thread-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(thread);
    expect(state.readWith).toEqual(["thread-1"]);
  });

  it("refuses a thread the person does not own with its own status", async () => {
    state.outcome = {
      state: "refused",
      code: "not-found",
      message: "That item could not be found.",
    };

    expect((await get("thread-1")).status).toBe(404);
  });

  it("answers 503 when the agent service is not running", async () => {
    state.outcome = { state: "unavailable", message: "The agent service is not running." };

    expect((await get("thread-1")).status).toBe(503);
  });
});
