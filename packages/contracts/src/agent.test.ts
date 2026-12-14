import { describe, expect, it } from "vitest";

import {
  AGENT_THREAD_SCHEMA_VERSION,
  AGENT_THREAD_VERSION_UNSUPPORTED,
  readAgentThread,
} from "./agent";

const thread = {
  schemaVersion: AGENT_THREAD_SCHEMA_VERSION,
  runId: "run-1",
  messages: [],
  status: "idle",
  abortReason: null,
  approvals: [],
};

describe("readAgentThread", () => {
  it("reads a payload in the version this app speaks", () => {
    expect(readAgentThread(thread)).toEqual({ state: "read", thread });
  });

  it("refuses a newer version instead of guessing what it means", () => {
    expect(readAgentThread({ ...thread, schemaVersion: AGENT_THREAD_SCHEMA_VERSION + 1 })).toEqual({
      state: "unsupported-version",
      message: AGENT_THREAD_VERSION_UNSUPPORTED,
    });
  });

  it("refuses an older payload that names no version", () => {
    const { schemaVersion, ...unversioned } = thread;
    void schemaVersion;

    expect(readAgentThread(unversioned)).toEqual({
      state: "unsupported-version",
      message: AGENT_THREAD_VERSION_UNSUPPORTED,
    });
  });

  it("refuses a payload with no approvals list instead of repairing it", () => {
    const { approvals, ...unlisted } = thread;
    void approvals;

    expect(readAgentThread(unlisted)).toEqual({ state: "unreadable" });
  });

  it("refuses something that is not a thread at all", () => {
    expect(readAgentThread(null)).toEqual({ state: "unreadable" });
    expect(readAgentThread({ error: "no" })).toEqual({ state: "unreadable" });
  });
});
