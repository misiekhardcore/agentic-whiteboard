import { describe, expect, it } from "vitest";

import {
  firstQueueItem,
  QUEUE_COLLAPSED_COUNT,
  QUEUE_EXPANDED_COUNT,
  queueDraftHasText,
  queueOrderAfterMove,
  queueShouldPauseOnEnd,
  visibleQueueItems,
} from "./chat-queue";

const item = (id: string, threadId = "thread-1") => ({
  id,
  threadId,
  text: id,
  position: Number(id.replace("q-", "")),
  createdAt: "2026-12-18T10:00:00.000Z",
});

const queue = ["q-1", "q-2", "q-3", "q-4", "q-5", "q-6", "q-7"].map((id) => item(id));

describe("the prompt queue view rules", () => {
  it("shows the next two prompts collapsed and five expanded", () => {
    expect(QUEUE_COLLAPSED_COUNT).toBe(2);
    expect(QUEUE_EXPANDED_COUNT).toBe(5);
    expect(visibleQueueItems(queue, false).map((one) => one.id)).toEqual(["q-1", "q-2"]);
    expect(visibleQueueItems(queue, true).map((one) => one.id)).toEqual([
      "q-1",
      "q-2",
      "q-3",
      "q-4",
      "q-5",
    ]);
  });

  it("enables the queue send only for non-space text", () => {
    expect(queueDraftHasText("")).toBe(false);
    expect(queueDraftHasText("   \n ")).toBe(false);
    expect(queueDraftHasText("  next  ")).toBe(true);
  });

  it("moves a dragged prompt to the dropped prompt's place", () => {
    const items = [item("q-1"), item("q-2"), item("q-3")];

    expect(queueOrderAfterMove(items, "q-3", "q-1")).toEqual(["q-3", "q-1", "q-2"]);
    expect(queueOrderAfterMove(items, "q-1", "q-1")).toEqual(["q-1", "q-2", "q-3"]);
    expect(queueOrderAfterMove(items, "q-9", "q-1")).toEqual(["q-1", "q-2", "q-3"]);
  });

  it("names the first prompt only when it belongs to the open chat", () => {
    expect(firstQueueItem(queue, "thread-1")?.id).toBe("q-1");
    expect(firstQueueItem(queue, "thread-2")).toBeNull();
    expect(firstQueueItem([], "thread-1")).toBeNull();
  });

  it("pauses on an error but not on a finished turn", () => {
    expect(queueShouldPauseOnEnd("error", false, 2)).toBe(true);
    expect(queueShouldPauseOnEnd("error", true, 2)).toBe(false);
    expect(queueShouldPauseOnEnd("error", false, 0)).toBe(false);
    expect(queueShouldPauseOnEnd("finished", false, 2)).toBe(false);
  });
});
