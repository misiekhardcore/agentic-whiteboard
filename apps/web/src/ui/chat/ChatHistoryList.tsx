"use client";

import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import type { ChatThreadSummary } from "@v2/contracts";

import { activeThreads, archivedThreads, contextLabel } from "./thread-list";

import { cn } from "@/app/_components/landing/cn";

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
    <div className="stack" data-testid="chat-history">
      {current.length === 0 ? (
        <p className="text-xs text-muted-foreground">No chats yet. Send a message to start one.</p>
      ) : (
        <ul className="stack-tight">
          {current.map((thread) => {
            const ariaCurrent = thread.id === selectedId ? "true" : undefined;

            return (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={() => onOpen(thread.id)}
                  aria-current={ariaCurrent}
                  className={cn(
                    "w-full stack-tight items-start rounded px-4 py-2 text-sm outline-none cursor-pointer hover:bg-accent",
                    thread.id === selectedId ? "bg-accent" : "",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <p className="truncate">{thread.title}</p>
                    {!!thread.branchedFrom && <Badge variant="tag">Branched</Badge>}
                  </span>
                  <p className="truncate text-xs text-muted-foreground">
                    {contextLabel(thread.context)} · {lastActivityLabel(thread.lastActivityAt)}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!!archived.length && (
        <ul className="stack-tight border-t border-border pt-4">
          <p className="text-muted-foreground">Archived</p>
          {archived.map((thread) => (
            <li
              key={thread.id}
              className="flex items-center justify-between gap-2 rounded px-4 py-2 text-sm"
            >
              <span className="stack-tight flex-1">
                <p className="truncate">{thread.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {contextLabel(thread.context)}
                </p>
              </span>
              <Button variant="ghost" size="xs" onClick={() => onRestore(thread.id)}>
                Restore
              </Button>
              <Button
                variant="ghost-destructive"
                size="xs"
                onClick={() => onDeleteArchived(thread.id)}
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
