import type { ChatThreadContext, ChatThreadSummary } from "@v2/contracts";

export function activeThreads(threads: readonly ChatThreadSummary[]): ChatThreadSummary[] {
  return threads.filter((thread) => thread.archivedAt === null);
}

export function archivedThreads(threads: readonly ChatThreadSummary[]): ChatThreadSummary[] {
  return threads.filter((thread) => thread.archivedAt !== null);
}

export function contextLabel(context: ChatThreadContext | null): string {
  if (context === null) return "No workspace";
  return context.workspaceName ?? "Workspace removed";
}

export function nextThreadId(
  threads: readonly ChatThreadSummary[],
  removedId: string,
): string | null {
  return activeThreads(threads).find((thread) => thread.id !== removedId)?.id ?? null;
}
