import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchThread } from "./chat-client";

const thread = {
  runId: "run-1",
  messages: [],
  status: "idle",
  abortReason: null,
  approvals: [],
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

describe("fetchThread", () => {
  it("reads the thread in the shape the contract declares", async () => {
    answers(thread);

    await expect(fetchThread("thread-1")).resolves.toEqual(thread);
  });

  it("shows a message instead of repairing a payload with no approvals list", async () => {
    const { approvals, ...unlisted } = thread;
    void approvals;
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
