"use client";

import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import type { CommentRecord, CommentThreadRecord } from "@v2/capabilities";
import { ChevronDown, ChevronRight, CircleCheck, Send, Trash2 } from "lucide-react";
import { useActionState } from "react";

import { focusCommentThread } from "./comment-store";
import { CommentItem } from "./CommentItem";
import { textField } from "./formData";

import { IconButton } from "@/src/ui/IconButton";

type ReplyState = { error: string | null; done: number };

export function CommentThread({
  thread,
  comments,
  authorOf,
  outdated,
  active,
  collapsed,
  editingCommentId,
  registerCard,
  onActivate,
  onToggleCollapse,
  onToggleResolve,
  onDeleteThread,
  onBeginEdit,
  onCancelEdit,
  onSaveEdit,
  onDeleteComment,
  onReply,
}: {
  thread: CommentThreadRecord;
  comments: readonly CommentRecord[];
  authorOf: (comment: CommentRecord) => { name: string; image: string | null };
  outdated: boolean;
  active: boolean;
  collapsed: boolean;
  editingCommentId: string | null;
  registerCard: (threadId: string, element: HTMLDivElement | null) => void;
  onActivate: (threadId: string) => void;
  onToggleCollapse: (threadId: string, resolved: boolean) => void;
  onToggleResolve: (thread: CommentThreadRecord) => void;
  onDeleteThread: (threadId: string) => void;
  onBeginEdit: (comment: CommentRecord) => void;
  onCancelEdit: () => void;
  onSaveEdit: (commentId: string, body: string) => Promise<boolean>;
  onDeleteComment: (commentId: string) => void;
  onReply: (threadId: string, body: string) => Promise<boolean>;
}) {
  const [replyState, replyAction, replyPending] = useActionState(
    async (previous: ReplyState, formData: FormData): Promise<ReplyState> => {
      const body = textField(formData, "body");
      const sent = await onReply(thread.id, body);
      return sent ? { error: null, done: previous.done + 1 } : previous;
    },
    { error: null, done: 0 },
  );

  return (
    <div
      ref={(element) => registerCard(thread.id, element)}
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
          <IconButton
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 shrink-0"
            label={collapsed ? "Expand thread" : "Collapse thread"}
            aria-expanded={!collapsed}
            onClick={() => onToggleCollapse(thread.id, thread.resolvedAt !== null)}
          >
            {collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
          </IconButton>
          <Button
            type="button"
            variant="link"
            className="doc-comment-anchor h-auto p-0 text-left text-sm font-medium underline-offset-4 hover:underline"
            onClick={() => {
              onActivate(thread.id);
              focusCommentThread(thread.id);
            }}
          >
            {thread.anchorQuote}
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 text-muted-foreground"
            label={thread.resolvedAt === null ? "Resolve" : "Reopen"}
            onClick={() => onToggleResolve(thread)}
          >
            <CircleCheck className="size-4" />
          </IconButton>
          <IconButton
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 text-destructive"
            label="Delete thread"
            onClick={() => onDeleteThread(thread.id)}
          >
            <Trash2 className="size-4" />
          </IconButton>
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
      {comments.map((comment) => (
        <CommentItem
          key={comment.id}
          comment={comment}
          author={authorOf(comment)}
          editing={editingCommentId === comment.id}
          onBeginEdit={onBeginEdit}
          onCancelEdit={onCancelEdit}
          onSaveEdit={onSaveEdit}
          onDelete={onDeleteComment}
        />
      ))}
      {!collapsed && (
        <form action={replyAction} className="flex gap-2">
          <Input
            key={replyState.done}
            name="body"
            aria-label="Reply to thread"
            className="flex-1 rounded border border-border px-2 py-1 text-sm"
            placeholder="Reply…"
            disabled={replyPending}
          />
          <IconButton
            type="submit"
            variant="ghost"
            size="icon-sm"
            className="h-7 w-7"
            label="Reply"
            disabled={replyPending}
          >
            <Send className="size-4" />
          </IconButton>
        </form>
      )}
    </div>
  );
}
