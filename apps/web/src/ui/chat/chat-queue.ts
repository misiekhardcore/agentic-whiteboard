import type { ChatQueueItem } from "@/src/ui/agent/chat-client";

export const QUEUE_COLLAPSED_COUNT = 2;

export const QUEUE_EXPANDED_COUNT = 5;

export function visibleQueueItems<T>(items: readonly T[], expanded: boolean): T[] {
  return items.slice(0, expanded ? QUEUE_EXPANDED_COUNT : QUEUE_COLLAPSED_COUNT);
}

export function queueDraftHasText(text: string): boolean {
  return text.trim().length > 0;
}

export function queueOrderAfterMove(
  items: readonly Pick<ChatQueueItem, "id">[],
  activeId: string,
  overId: string,
): string[] {
  const ids = items.map((item) => item.id);
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from === -1 || to === -1 || from === to) return ids;

  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return ids;
  next.splice(to, 0, moved);
  return next;
}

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
