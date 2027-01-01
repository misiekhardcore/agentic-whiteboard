import type { ChatThreadSummary } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { activeThreads, archivedThreads, contextLabel, nextThreadId } from "./thread-list";

function thread(id: string, archivedAt: string | null = null): ChatThreadSummary {
  return {
    id,
    title: `Chat ${id}`,
    context: null,
    lastActivityAt: "2026-12-09T10:00:00.000Z",
    archivedAt,
    branchedFrom: null,
  };
}

describe("the chat history list", () => {
  it("keeps the archived chats out of the active list", () => {
    const threads = [thread("one"), thread("two", "2026-12-01T10:00:00.000Z")];

    expect(activeThreads(threads).map((one) => one.id)).toEqual(["one"]);
    expect(archivedThreads(threads).map((one) => one.id)).toEqual(["two"]);
  });

  it("names the workspace a chat was started about, or says there was none", () => {
    expect(contextLabel({ workspaceId: "ws-1", workspaceName: "Launch plan" })).toBe("Launch plan");
    expect(contextLabel({ workspaceId: "ws-1", workspaceName: null })).toBe("Workspace removed");
    expect(contextLabel(null)).toBe("No workspace");
  });

  it("selects the next active chat after one is archived or deleted", () => {
    const threads = [thread("one"), thread("two"), thread("three")];

    expect(nextThreadId(threads, "one")).toBe("two");
    expect(nextThreadId([thread("one")], "one")).toBeNull();
  });
});
