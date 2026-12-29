"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import type { CommentRecord, CommentThreadRecord } from "@v2/capabilities";
import { ChevronDown, ChevronRight, CircleCheck, Pencil, Trash2 } from "lucide-react";

import { focusCommentThread } from "./comment-store";
import { useCommentsPanel, type CommentUser } from "./useCommentsPanel";

import { initialsOf } from "@/src/ui/initials";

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

  function renderComment(comment: CommentRecord) {
    const author = panel.authorOf(comment);
    return (
      <div
        key={comment.id}
        className="flex gap-2 pl-2 border-l border-border space-y-1"
        data-testid="comment"
        data-comment-id={comment.id}
      >
        <Avatar className="size-6 shrink-0">
          {author.image !== null && <AvatarImage src={author.image} alt="" />}
          <AvatarFallback>{initialsOf(author.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-1">
          {panel.editing === comment.id ? (
            <div className="flex gap-2">
              <Input
                aria-label="Edit comment"
                className="flex-1 rounded border border-border px-2 py-1 text-sm"
                value={panel.editText}
                onChange={(e) => panel.setEditText(e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => {
                  void panel.saveEdit(comment.id);
                }}
              >
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => panel.setEditing(null)}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm">{comment.body}</p>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 text-muted-foreground"
                  aria-label="Edit"
                  onClick={() => panel.beginEdit(comment)}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 text-destructive"
                  aria-label="Delete comment"
                  onClick={() => {
                    void panel.removeComment(comment.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderThread(thread: CommentThreadRecord) {
    const outdated = panel.threadStates[thread.id] === "outdated";
    const active = panel.activeThreadId === thread.id;
    const collapsed = panel.isCollapsed(thread);
    return (
      <div
        key={thread.id}
        ref={(element) => {
          if (element === null) panel.cards.current.delete(thread.id);
          else panel.cards.current.set(thread.id, element);
        }}
        className={
          active
            ? "rounded-md border border-ring bg-muted/40 p-3 space-y-2"
            : "rounded-md border border-border p-3 space-y-2"
        }
        data-testid="comment-thread"
        data-thread-id={thread.id}
        data-outdated={outdated ? "true" : "false"}
        data-active={active ? "true" : "false"}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 shrink-0"
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand thread" : "Collapse thread"}
              onClick={() => panel.toggleCollapse(thread.id, thread.resolvedAt !== null)}
            >
              {collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
            <Button
              type="button"
              variant="link"
              className="doc-comment-anchor h-auto p-0 text-left text-sm font-medium underline-offset-4 hover:underline"
              onClick={() => {
                panel.setActiveThreadId(thread.id);
                focusCommentThread(thread.id);
              }}
            >
              {thread.anchorQuote}
            </Button>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 text-muted-foreground"
              aria-label={thread.resolvedAt === null ? "Resolve" : "Reopen"}
              onClick={() => {
                void panel.toggleResolve(thread);
              }}
            >
              <CircleCheck className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 text-destructive"
              aria-label="Delete thread"
              onClick={() => {
                void panel.removeThread(thread.id);
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!!outdated && (
            <Badge variant="secondary" data-testid="comment-outdated">
              Outdated
            </Badge>
          )}
          {thread.resolvedAt !== null && <Badge variant="outline">Resolved</Badge>}
        </div>
        {(panel.commentsByThread[thread.id] ?? []).map(renderComment)}
        {!collapsed && (
          <div className="flex gap-2">
            <Input
              aria-label="Reply to thread"
              className="flex-1 rounded border border-border px-2 py-1 text-sm"
              placeholder="Reply…"
              value={panel.replyText[thread.id] ?? ""}
              onChange={(e) =>
                panel.setReplyText((prev) => ({ ...prev, [thread.id]: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") void panel.createReply(thread.id);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                void panel.createReply(thread.id);
              }}
            >
              Reply
            </Button>
          </div>
        )}
      </div>
    );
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
      {panel.threads.map(renderThread)}
    </div>
  );
}
