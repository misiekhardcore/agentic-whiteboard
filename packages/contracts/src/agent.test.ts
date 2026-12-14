import { describe, expect, it } from "vitest";

import { readAgentThread } from "./agent";

const thread = {
  runId: "run-1",
  messages: [],
  status: "idle",
  abortReason: null,
  approvals: [],
};

describe("readAgentThread", () => {
  it("reads a payload in the shape the contract declares", () => {
    expect(readAgentThread(thread)).toEqual(thread);
  });

  it("refuses a payload with no approvals list instead of repairing it", () => {
    const { approvals, ...unlisted } = thread;
    void approvals;

    expect(readAgentThread(unlisted)).toBeNull();
  });

  it("refuses a payload whose status is not a run status", () => {
    expect(readAgentThread({ ...thread, status: "finished" })).toBeNull();
  });

  it("refuses something that is not a thread at all", () => {
    expect(readAgentThread(null)).toBeNull();
    expect(readAgentThread({ error: "no" })).toBeNull();
  });
});
