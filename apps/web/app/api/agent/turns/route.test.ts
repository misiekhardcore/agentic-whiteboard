import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type State = {
  session: SessionActor | null;
  opened: Record<string, unknown>;
  openedWith: { threadId: string; workspaceId: string | null; text: string }[];
  forwarded: { runId: string; text: string }[];
};

const state = vi.hoisted((): State => ({
  session: null,
  opened: {},
  openedWith: [],
  forwarded: [],
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/agent-runs", () => ({
  openTurn: (input: { threadId: string; workspaceId: string | null; text: string }) => {
    state.openedWith.push({
      threadId: input.threadId,
      workspaceId: input.workspaceId,
      text: input.text,
    });
    return Promise.resolve(state.opened);
  },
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
    new Request("http://app.test/api/agent/turns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  state.session = ada;
  state.opened = { state: "opened", runId: "run-1" };
  state.openedWith.length = 0;
  state.forwarded.length = 0;
});

describe("the turn route", () => {
  it("refuses a signed-out turn before it reaches the agent", async () => {
    state.session = null;

    expect(
      (await post({ threadId: "thread-1", messageId: "m-1", text: "Plan a launch." })).status,
    ).toBe(401);
    expect(state.forwarded).toEqual([]);
  });

  it("refuses a body without a thread, a message id or text", async () => {
    expect((await post({ messageId: "m-1", text: "Plan a launch." })).status).toBe(400);
    expect((await post({ threadId: "thread-1", text: "Plan a launch." })).status).toBe(400);
    expect((await post({ threadId: "thread-1", messageId: "m-1", text: "   " })).status).toBe(400);
    expect(state.forwarded).toEqual([]);
  });

  it("opens the named thread with no workspace when the dashboard sends the turn", async () => {
    const response = await post({
      threadId: "thread-1",
      messageId: "m-1",
      text: " Plan a launch. ",
    });

    expect(response.status).toBe(200);
    expect(state.openedWith).toEqual([
      { threadId: "thread-1", workspaceId: null, text: "Plan a launch." },
    ]);
    expect(state.forwarded).toEqual([{ runId: "run-1", text: "Plan a launch." }]);
  });

  it("records the workspace a workspace page sent with the turn", async () => {
    await post({
      threadId: "thread-1",
      workspaceId: "ws-1",
      messageId: "m-1",
      text: "Rename this workspace.",
    });

    expect(state.openedWith).toEqual([
      { threadId: "thread-1", workspaceId: "ws-1", text: "Rename this workspace." },
    ]);
  });

  it("refuses a workspace that is not a name", async () => {
    expect(
      (await post({ threadId: "thread-1", workspaceId: 7, messageId: "m-1", text: "Hello." }))
        .status,
    ).toBe(400);
    expect(state.forwarded).toEqual([]);
  });

  it("answers a busy conversation with 409 and forwards nothing", async () => {
    state.opened = { state: "busy" };

    expect(
      (await post({ threadId: "thread-1", messageId: "m-1", text: "Plan a launch." })).status,
    ).toBe(409);
    expect(state.forwarded).toEqual([]);
  });

  it("answers a resent message with the run it already opened", async () => {
    state.opened = { state: "existing", runId: "run-1", status: "running" };

    const response = await post({
      threadId: "thread-1",
      messageId: "m-1",
      text: "Plan a launch.",
    });

    expect(await response.json()).toEqual({ runId: "run-1", status: "running" });
    expect(state.forwarded).toEqual([]);
  });
});
