import { AGENT_THREAD_SCHEMA_VERSION, AGENT_THREAD_VERSION_UNSUPPORTED } from "@v2/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchThread } from "./chat-client";

const thread = {
  schemaVersion: AGENT_THREAD_SCHEMA_VERSION,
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
  it("reads the thread in the version this app speaks", async () => {
    answers(thread);

    await expect(fetchThread("thread-1")).resolves.toEqual(thread);
  });

  it("shows a message for a version it does not support", async () => {
    answers({ ...thread, schemaVersion: AGENT_THREAD_SCHEMA_VERSION + 1 });

    await expect(fetchThread("thread-1")).resolves.toEqual({
      error: AGENT_THREAD_VERSION_UNSUPPORTED,
    });
  });

  it("shows a message instead of repairing a payload with no approvals list", async () => {
    const { approvals, ...unlisted } = thread;
    void approvals;
    answers(unlisted);

    await expect(fetchThread("thread-1")).resolves.toEqual({
      error: "The conversation could not be read.",
    });
  });
});
