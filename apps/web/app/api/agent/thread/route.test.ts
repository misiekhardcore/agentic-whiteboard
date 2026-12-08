import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type State = {
  session: SessionActor | null;
  outcome: Record<string, unknown>;
  read: number;
};

const state = vi.hoisted((): State => ({ session: null, outcome: {}, read: 0 }));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/agent-runs", () => ({
  loadThread: () => {
    state.read += 1;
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

function get(): Promise<Response> {
  return GET();
}

const thread = { runId: null, messages: [], status: "idle", abortReason: null, approvals: [] };

beforeEach(() => {
  state.session = ada;
  state.outcome = { state: "ready", thread };
  state.read = 0;
});

describe("the thread route", () => {
  it("refuses a signed-out read", async () => {
    state.session = null;

    expect((await get()).status).toBe(401);
    expect(state.read).toBe(0);
  });

  it("reads the person's conversation without a workspace name", async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(thread);
    expect(state.read).toBe(1);
  });

  it("answers 503 when the agent service is not running", async () => {
    state.outcome = { state: "unavailable", message: "The agent service is not running." };

    expect((await get()).status).toBe(503);
  });
});
