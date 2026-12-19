import { describe, expect, it } from "vitest";

import { firstQueueItem, queueShouldPauseOnEnd } from "./chat-queue";

const item = (id: string, threadId = "thread-1") => ({
  id,
  threadId,
  text: id,
  position: Number(id.replace("q-", "")),
  createdAt: "2026-12-18T10:00:00.000Z",
});

const queue = ["q-1", "q-2", "q-3", "q-4", "q-5", "q-6", "q-7"].map((id) => item(id));

describe("the prompt queue session rules", () => {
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
