import type { ChatQueueItem } from "@/src/ui/agent/chat-client";

export function firstQueueItem(
  items: readonly ChatQueueItem[],
  threadId: string,
): ChatQueueItem | null {
  const first = items[0];
  if (first === undefined || first.threadId !== threadId) return null;
  return first;
}

export function queueShouldPauseOnEnd(
  outcome: "finished" | "error",
  paused: boolean,
  itemCount: number,
): boolean {
  if (outcome === "error") return itemCount > 0 && !paused;
  return false;
}
