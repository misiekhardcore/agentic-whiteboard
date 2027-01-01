import type { ChatThreadSummary } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { threadActions } from "./thread-actions";

const thread: ChatThreadSummary = {
  id: "thread-1",
  title: "Launch plan",
  context: null,
  lastActivityAt: "2026-12-09T10:00:00.000Z",
  archivedAt: null,
  branchedFrom: null,
};

describe("the chat actions menu", () => {
  it("puts archive and delete at the end and marks only them destructive", () => {
    const actions = threadActions(thread);

    expect(actions.map((action) => action.id)).toEqual(["history", "rename", "archive", "delete"]);
    expect(actions.slice(-2).map((action) => action.destructive)).toEqual([true, true]);
    expect(actions.slice(0, 2).map((action) => action.destructive)).toEqual([false, false]);
  });

  it("asks for confirmation before archive and delete, and names the chat", () => {
    const actions = threadActions(thread);
    const archive = actions.find((action) => action.id === "archive");
    const remove = actions.find((action) => action.id === "delete");

    expect(archive?.confirmation?.title).toContain("Launch plan");
    expect(archive?.confirmation?.confirmLabel).toBe("Archive");
    expect(archive?.confirmation?.pendingLabel).toBe("Archiving…");
    expect(remove?.confirmation?.title).toContain("Launch plan");
    expect(remove?.confirmation?.description).toContain("transcript");
    expect(remove?.confirmation?.confirmLabel).toBe("Delete");
    expect(remove?.confirmation?.pendingLabel).toBe("Deleting…");

    const plain = actions.filter((action) => !action.destructive);
    expect(plain.map((action) => action.confirmation)).toEqual([null, null]);
  });

  it("offers only the history when no chat is selected", () => {
    expect(threadActions(null).map((action) => action.id)).toEqual(["history"]);
  });
});
