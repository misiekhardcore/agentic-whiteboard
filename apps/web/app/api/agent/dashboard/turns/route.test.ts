import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

const state = vi.hoisted(() => ({
  session: null as SessionActor | null,
  opened: {},
  forwarded: [] as { runId: string; text: string }[],
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/agent-runs", () => ({
  openDashboardTurn: () => Promise.resolve(state.opened),
  forwardTurn: (runId: string, text: string) => {
    state.forwarded.push({ runId, text });
    return Promise.resolve(new Response("stream", { status: 200 }));
  },
}));

const { POST } = await import("./route");

const ada: SessionActor = {
  actor: { type: "user", userId: "user-ada", accountId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  account: { id: "user-ada", organizationId: null, name: "Ada" },
  role: null,
};

function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://app.test/api/agent/dashboard/turns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  state.session = ada;
  state.opened = { state: "opened", runId: "run-1" };
  state.forwarded.length = 0;
});

describe("the dashboard turn route", () => {
  it("refuses a signed-out turn before it reaches the agent", async () => {
    state.session = null;

    expect((await post({ messageId: "m-1", text: "Plan a launch." })).status).toBe(401);
    expect(state.forwarded).toEqual([]);
  });

  it("refuses a body without a message id or text", async () => {
    expect((await post({ text: "Plan a launch." })).status).toBe(400);
    expect((await post({ messageId: "m-1", text: "   " })).status).toBe(400);
    expect(state.forwarded).toEqual([]);
  });

  it("opens the dashboard conversation and forwards the turn to the agent", async () => {
    const response = await post({ messageId: "m-1", text: " Plan a launch. " });

    expect(response.status).toBe(200);
    expect(state.forwarded).toEqual([{ runId: "run-1", text: "Plan a launch." }]);
  });

  it("answers a busy conversation with 409 and forwards nothing", async () => {
    state.opened = { state: "busy" };

    expect((await post({ messageId: "m-1", text: "Plan a launch." })).status).toBe(409);
    expect(state.forwarded).toEqual([]);
  });

  it("answers a resent message with the run it already opened", async () => {
    state.opened = { state: "existing", runId: "run-1", status: "running" };

    const response = await post({ messageId: "m-1", text: "Plan a launch." });

    expect(await response.json()).toEqual({ runId: "run-1", status: "running" });
    expect(state.forwarded).toEqual([]);
  });
});
