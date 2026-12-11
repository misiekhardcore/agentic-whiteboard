import type { ChatThreadSummary } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { chatThreadsReducer, initialChatThreadsState } from "./chat-threads-state";

const first: ChatThreadSummary = {
  id: "thread-1",
  title: "New chat",
  context: null,
  lastActivityAt: "2026-12-09T10:00:00.000Z",
  archivedAt: null,
  branchedFrom: null,
};

describe("the chat thread state", () => {
  it("adds a created chat at the top and selects it", () => {
    const state = chatThreadsReducer(
      { ...initialChatThreadsState, loading: true },
      { type: "created", thread: first },
    );

    expect(state.threads.map((thread) => thread.id)).toEqual(["thread-1"]);
    expect(state.selectedId).toBe("thread-1");
    expect(state.loading).toBe(false);
  });

  it("closes the rename and confirmation when another chat opens", () => {
    const state = chatThreadsReducer(
      { ...initialChatThreadsState, renaming: true, confirmAction: "delete" },
      { type: "opening", threadId: "thread-2" },
    );

    expect(state.selectedId).toBe("thread-2");
    expect(state.loading).toBe(true);
    expect(state.renaming).toBe(false);
    expect(state.confirmAction).toBeNull();
  });

  it("holds the destructive action until it is confirmed or cancelled", () => {
    const asked = chatThreadsReducer(
      { ...initialChatThreadsState, renaming: true },
      { type: "confirm-asked", action: "archive" },
    );

    expect(asked.confirmAction).toBe("archive");
    expect(asked.renaming).toBe(false);
    expect(chatThreadsReducer(asked, { type: "confirm-cancelled" }).confirmAction).toBeNull();
  });

  it("stops loading and names the error when a chat cannot be read", () => {
    const state = chatThreadsReducer(
      { ...initialChatThreadsState, loading: true },
      { type: "open-failed", message: "The conversation could not be read." },
    );

    expect(state.loading).toBe(false);
    expect(state.error).toBe("The conversation could not be read.");
  });

  it("keeps the selected chat after a rename", () => {
    const state = chatThreadsReducer(
      {
        ...initialChatThreadsState,
        threads: [first],
        selectedId: first.id,
        renaming: true,
      },
      { type: "renamed", thread: { ...first, title: "Q1 launch" } },
    );

    expect(state.threads[0]?.title).toBe("Q1 launch");
    expect(state.selectedId).toBe(first.id);
    expect(state.renaming).toBe(false);
  });

  it("shows the conversation list until a chat opens or starts", () => {
    const open = chatThreadsReducer(initialChatThreadsState, { type: "history-opened" });
    expect(open.historyOpen).toBe(true);

    const opening = chatThreadsReducer(open, { type: "opening", threadId: "thread-2" });
    expect(opening.historyOpen).toBe(false);

    const created = chatThreadsReducer(open, { type: "created", thread: first });
    expect(created.historyOpen).toBe(false);
  });

  it("clears the selection when the last chat is gone", () => {
    const state = chatThreadsReducer(
      { ...initialChatThreadsState, threads: [first], selectedId: first.id },
      { type: "cleared" },
    );

    expect(state.selectedId).toBeNull();
    expect(state.loading).toBe(false);
  });
});
