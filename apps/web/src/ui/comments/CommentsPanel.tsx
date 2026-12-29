"use client";

import { CommentThread } from "./CommentThread";
import { useCommentsPanel, type CommentUser } from "./useCommentsPanel";

export function CommentsPanel({
  workspaceId,
  surface,
  currentUser,
}: {
  workspaceId: string;
  surface: "document" | "canvas";
  currentUser?: CommentUser;
}) {
  const panel = useCommentsPanel(workspaceId, surface, currentUser);

  function registerCard(threadId: string, element: HTMLDivElement | null) {
    if (element === null) panel.cards.current.delete(threadId);
    else panel.cards.current.set(threadId, element);
  }

  if (panel.loading) return <p className="text-sm text-muted-foreground">Loading comments…</p>;

  return (
    <div className="space-y-4" data-testid={`comments-panel-${surface}`}>
      {panel.error !== null && (
        <p className="text-sm text-destructive" role="alert">
          {panel.error}
        </p>
      )}
      {panel.threads.length === 0 && (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      )}
      {panel.threads.map((thread) => (
        <CommentThread
          key={thread.id}
          thread={thread}
          comments={panel.commentsByThread[thread.id] ?? []}
          authorOf={panel.authorOf}
          outdated={panel.threadStates[thread.id] === "outdated"}
          active={panel.activeThreadId === thread.id}
          collapsed={panel.isCollapsed(thread)}
          editingCommentId={panel.editing}
          registerCard={registerCard}
          onActivate={panel.setActiveThreadId}
          onToggleCollapse={panel.toggleCollapse}
          onToggleResolve={(target) => {
            void panel.toggleResolve(target);
          }}
          onDeleteThread={(threadId) => {
            void panel.removeThread(threadId);
          }}
          onBeginEdit={panel.beginEdit}
          onCancelEdit={panel.cancelEdit}
          onSaveEdit={panel.saveEdit}
          onDeleteComment={(commentId) => {
            void panel.removeComment(commentId);
          }}
          onReply={panel.createReply}
        />
      ))}
    </div>
  );
}
