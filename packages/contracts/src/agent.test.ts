import { describe, expect, it } from "vitest";

import { readAgentThread } from "./agent";

const thread = {
  runId: "run-1",
  messages: [],
  status: "idle",
  abortReason: null,
};

describe("readAgentThread", () => {
  it("reads a payload in the shape the contract declares", () => {
    expect(readAgentThread(thread)).toEqual(thread);
  });

  it("refuses a payload with no messages list instead of repairing it", () => {
    const { messages, ...unlisted } = thread;
    void messages;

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
