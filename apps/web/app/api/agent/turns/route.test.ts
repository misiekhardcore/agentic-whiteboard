import { isRecord } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type State = {
  session: SessionActor | null;
  opened: Record<string, unknown>;
  openedWith: {
    threadId: string;
    workspaceId: string | null;
    text: string;
    editMessageId?: string | null;
    retry?: boolean;
  }[];
  forwarded: { runId: string; text: string; retry: boolean }[];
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
  openTurn: (input: {
    threadId: string;
    workspaceId: string | null;
    text: string;
    editMessageId?: string | null;
    retry?: boolean;
  }) => {
    state.openedWith.push({
      threadId: input.threadId,
      workspaceId: input.workspaceId,
      text: input.text,
      ...(input.editMessageId === undefined ? {} : { editMessageId: input.editMessageId }),
      ...(input.retry === undefined ? {} : { retry: input.retry }),
    });
    return Promise.resolve(state.opened);
  },
  forwardTurn: (runId: string, text: string, retry: boolean) => {
    state.forwarded.push({ runId, text, retry });
    return Promise.resolve(new Response("stream", { status: 200 }));
  },
}));

const { POST } = await import("./route");

const ada: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-ada", organizationId: "user-ada" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "user-ada", name: "Ada", personal: true },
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
      {
        threadId: "thread-1",
        workspaceId: null,
        text: "Plan a launch.",
        editMessageId: null,
        retry: false,
      },
    ]);
    expect(state.forwarded).toEqual([{ runId: "run-1", text: "Plan a launch.", retry: false }]);
  });

  it("passes the message an edit replaces and the retry flag to the turn", async () => {
    state.opened = { state: "opened", runId: "run-1", retry: true };

    const response = await post({
      threadId: "thread-1",
      messageId: "m-2",
      text: "Plan the cache.",
      editMessageId: "m-1",
      retry: true,
    });

    expect(response.status).toBe(200);
    expect(state.openedWith[0]).toMatchObject({ editMessageId: "m-1", retry: true });
    expect(state.forwarded).toEqual([{ runId: "run-1", text: "Plan the cache.", retry: true }]);
  });

  it("refuses an edit target or a retry flag that is not the right shape", async () => {
    expect(
      (
        await post({
          threadId: "thread-1",
          messageId: "m-2",
          text: "Plan the cache.",
          editMessageId: 7,
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await post({
          threadId: "thread-1",
          messageId: "m-2",
          text: "Plan the cache.",
          retry: "yes",
        })
      ).status,
    ).toBe(400);
    expect(state.forwarded).toEqual([]);
  });

  it("records the workspace a workspace page sent with the turn", async () => {
    await post({
      threadId: "thread-1",
      workspaceId: "ws-1",
      messageId: "m-1",
      text: "Rename this workspace.",
    });

    expect(state.openedWith).toEqual([
      {
        threadId: "thread-1",
        workspaceId: "ws-1",
        text: "Rename this workspace.",
        editMessageId: null,
        retry: false,
      },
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

  it("maps a refusal through the shared status table", async () => {
    state.opened = {
      state: "refused",
      code: "unavailable",
      message: "The credits could not be reserved.",
    };

    const response = await post({
      threadId: "thread-1",
      messageId: "m-1",
      text: "Plan a launch.",
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: "unavailable",
      error: "The credits could not be reserved.",
    });
  });

  it("answers a spent allowance with the figures, the reset date and the upgrade path", async () => {
    state.opened = {
      state: "exhausted",
      message: "You have 2 of 60 credits left (58 used, 0 reserved), and a run reserves 5.",
      budget: {
        allowed: false,
        limit: 60,
        used: 58,
        reserved: 0,
        remaining: 2,
        grant: 5,
        planId: "free",
        periodEnd: "2027-01-01T00:00:00.000Z",
        upgrade: { planId: "pro", name: "Pro" },
      },
    };

    const response = await post({
      threadId: "thread-1",
      messageId: "m-1",
      text: "Plan a launch.",
    });

    expect(response.status).toBe(402);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      code: "out-of-credits",
      budget: { remaining: 2, periodEnd: "2027-01-01T00:00:00.000Z" },
    });
    if (!isRecord(body) || typeof body.error !== "string") {
      throw new Error("The refusal did not name the exhausted credits.");
    }
    expect(body.error).toContain("2 of 60 credits left");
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
