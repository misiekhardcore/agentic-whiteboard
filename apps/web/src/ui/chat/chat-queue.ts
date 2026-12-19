import type { ChatQueueItem } from "@/src/ui/agent/chat-client";

export function firstQueueItem(
  items: readonly ChatQueueItem[],
  threadId: string,
): ChatQueueItem | null {
  const first = items[0];
  if (first === undefined || first.threadId !== threadId) return null;
  return first;
}
