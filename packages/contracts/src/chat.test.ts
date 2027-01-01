import { describe, expect, it } from "vitest";

import {
  chatMessageIntent,
  isChatThreadSummary,
  readChatThreadSummary,
  threadTitleFromMessage,
} from "./chat";

describe("chatMessageIntent", () => {
  it("appends when the sent text is not a stored prompt", () => {
    expect(
      chatMessageIntent({ text: "Plan the schema", target: null, isNewest: true, runStatus: null }),
    ).toBe("append");
  });

  it("retries the newest prompt that failed when its text did not change", () => {
    expect(
      chatMessageIntent({
        text: "  Plan the schema \n",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "failed",
      }),
    ).toBe("retry");
  });

  it("rewinds when an earlier prompt is sent again", () => {
    expect(
      chatMessageIntent({
        text: "Plan the schema",
        target: { text: "Plan the schema" },
        isNewest: false,
        runStatus: "failed",
      }),
    ).toBe("rewind");
  });

  it("rewinds when a successful newest prompt is sent again", () => {
    expect(
      chatMessageIntent({
        text: "Plan the schema",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "idle",
      }),
    ).toBe("rewind");
  });

  it("rewinds when the text changed, even on a failed newest prompt", () => {
    expect(
      chatMessageIntent({
        text: "Plan the cache",
        target: { text: "Plan the schema" },
        isNewest: true,
        runStatus: "failed",
      }),
    ).toBe("rewind");
  });
});

describe("threadTitleFromMessage", () => {
  it("names a branch from the first line of the message it copied", () => {
    expect(threadTitleFromMessage("Plan the invoicing schema\nfor the launch")).toBe(
      "Plan the invoicing schema",
    );
  });

  it("truncates a long title", () => {
    const long = "a".repeat(150);
    expect(threadTitleFromMessage(long).length).toBe(120);
  });
});

describe("isChatThreadSummary", () => {
  it("accepts a full summary", () => {
    const summary = {
      id: "thread-1",
      title: "Chat",
      context: { workspaceId: "ws-1", workspaceName: "Workspace" },
      lastActivityAt: "2026-01-01T00:00:00.000Z",
      archivedAt: null,
      branchedFrom: { threadId: "thread-0", messageId: "message-0" },
    };
    expect(isChatThreadSummary(summary)).toBe(true);
    expect(readChatThreadSummary(summary)).toEqual(summary);
  });

  it("accepts null branches", () => {
    expect(
      isChatThreadSummary({
        id: "thread-1",
        title: "Chat",
        context: null,
        lastActivityAt: "2026-01-01T00:00:00.000Z",
        archivedAt: "2026-01-02T00:00:00.000Z",
        branchedFrom: null,
      }),
    ).toBe(true);
  });

  it("rejects malformed summaries", () => {
    expect(isChatThreadSummary(null)).toBe(false);
    expect(isChatThreadSummary({ id: "thread-1" })).toBe(false);
    expect(readChatThreadSummary({ id: "thread-1" })).toBeNull();
  });
});
