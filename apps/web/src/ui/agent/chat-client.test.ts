import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchRunBudget, fetchThread, fetchThreads } from "./chat-client";

const thread = {
  runId: "run-1",
  messages: [],
  status: "idle",
  abortReason: null,
};

const summary = {
  id: "t1",
  title: "Title",
  context: null,
  lastActivityAt: "2026-01-01T00:00:00Z",
  archivedAt: null,
  branchedFrom: null,
};

const runBudget = {
  budget: {
    limit: 10,
    used: 2,
    reserved: 0,
    remaining: 8,
    grant: 5,
    allowed: true,
    periodEnd: null,
    planId: "free",
    upgrade: null,
  },
  message: null,
};

function answers(body: unknown, status = 200): void {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchRunBudget", () => {
  it("reads the run budget", async () => {
    answers(runBudget);
    await expect(fetchRunBudget()).resolves.toEqual(runBudget);
  });
});

describe("fetchThreads", () => {
  it("reads the thread list", async () => {
    answers({ threads: [summary] });
    await expect(fetchThreads()).resolves.toEqual({ threads: [summary] });
  });
});

describe("fetchThread", () => {
  it("reads the thread in the shape the contract declares", async () => {
    answers(thread);

    await expect(fetchThread("thread-1")).resolves.toEqual(thread);
  });

  it("shows a message instead of repairing a payload with no messages list", async () => {
    const { messages, ...unlisted } = thread;
    void messages;
    answers(unlisted);

    await expect(fetchThread("thread-1")).resolves.toEqual({
      error: "The conversation could not be read.",
    });
  });

  it("shows a message when the agent answers something that is not a thread", async () => {
    answers({ error: "The agent service is not answering." });

    await expect(fetchThread("thread-1")).resolves.toEqual({
      error: "The conversation could not be read.",
    });
  });
});
