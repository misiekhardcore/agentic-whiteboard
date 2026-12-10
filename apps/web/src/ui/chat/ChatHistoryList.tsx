"use client";

import { Button } from "@konopskidev/ui/components/button";
import type { ChatThreadSummary } from "@v2/contracts";

import { activeThreads, archivedThreads, contextLabel } from "./thread-list";

function lastActivityLabel(iso: string): string {
  return iso.slice(0, 10);
}

export function ChatHistoryList({
  threads,
  selectedId,
  onOpen,
  onRestore,
  onDeleteArchived,
}: {
  threads: readonly ChatThreadSummary[];
  selectedId: string | null;
  onOpen: (threadId: string) => void;
  onRestore: (threadId: string) => void;
  onDeleteArchived: (threadId: string) => void;
}) {
  const current = activeThreads(threads);
  const archived = archivedThreads(threads);

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
      data-testid="chat-history"
    >
      {current.length === 0 ? (
        <p className="text-xs text-muted-foreground">No chats yet. Send a message to start one.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {current.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => onOpen(thread.id)}
                aria-current={thread.id === selectedId ? "true" : undefined}
                className={
                  thread.id === selectedId
                    ? "flex w-full flex-col rounded px-2 py-1 text-left text-sm outline-none ring-1 ring-border"
                    : "flex w-full flex-col rounded px-2 py-1 text-left text-sm outline-none hover:bg-accent"
                }
              >
                <span className="flex items-center gap-1">
                  <span className="truncate">{thread.title}</span>
                  {thread.branchedFrom === null ? null : (
                    <span className="shrink-0 rounded-full border border-border px-1.5 text-xs text-muted-foreground">
                      Branched
                    </span>
                  )}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {contextLabel(thread.context)} · {lastActivityLabel(thread.lastActivityAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {archived.length === 0 ? null : (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          <p className="text-xs font-medium text-muted-foreground">Archived</p>
          {archived.map((thread) => (
            <div
              key={thread.id}
              className="flex items-center justify-between gap-2 rounded px-2 py-1 text-sm"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{thread.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {contextLabel(thread.context)}
                </span>
              </span>
              <Button variant="ghost" size="xs" onClick={() => onRestore(thread.id)}>
                Restore
              </Button>
              <Button variant="ghost" size="xs" onClick={() => onDeleteArchived(thread.id)}>
                Delete
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
