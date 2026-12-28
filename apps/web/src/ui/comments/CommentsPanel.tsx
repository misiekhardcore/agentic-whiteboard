"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import { ChevronDown, ChevronRight, CircleCheck, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { focusCommentThread, onCommentFocus, onCommentState } from "./events";
import type { CommentAnchorState } from "./events";
import { useComments, type CommentRecord, type CommentThreadRecord } from "./useComments";

import { apiClient, apiOutcome } from "@/src/api/client";
import { initialsOf } from "@/src/ui/initials";

type CurrentUser = { userId: string; name: string; image: string | null } | null;

export function CommentsPanel({
  workspaceId,
  surface,
  currentUser,
}: {
  workspaceId: string;
  surface: "document" | "canvas";
  currentUser?: CurrentUser;
}) {
  const { threads, commentsByThread, loading, reload } = useComments(workspaceId, surface);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threadStates, setThreadStates] = useState<Record<string, CommentAnchorState>>({});
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const cards = useRef(new Map<string, HTMLDivElement>());

  useEffect(
    () =>
      onCommentFocus((threadId) => {
        setActiveThreadId(threadId);
      }),
    [],
  );

  useEffect(
    () =>
      onCommentState((threadId, state) => {
        setThreadStates((prev) =>
          prev[threadId] === state ? prev : { ...prev, [threadId]: state },
        );
      }),
    [],
  );

  useEffect(() => {
    if (activeThreadId === null) return;
    cards.current.get(activeThreadId)?.scrollIntoView({ block: "nearest" });
  }, [activeThreadId, threads]);

  async function readOutcome(call: () => Promise<Response>, fallback: string): Promise<boolean> {
    const outcome = await apiOutcome(
      call,
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      fallback,
    );
    if (!outcome.ok) {
      setError(outcome.error);
      return false;
    }
    setError(null);
    return true;
  }

  async function createReply(threadId: string) {
    const body = replyText[threadId]?.trim();
    if (body === undefined || body.length === 0) return;
    const ok = await readOutcome(
      () =>
        apiClient().api.comments.threads[":threadId"].replies.$post({
          param: { threadId },
          json: { body },
        }),
      "Could not reply.",
    );
    if (!ok) return;
    setReplyText((prev) => ({ ...prev, [threadId]: "" }));
    void reload();
  }

  async function toggleResolve(thread: CommentThreadRecord) {
    const ok = await readOutcome(
      () =>
        apiClient().api.comments.threads[":threadId"].resolve.$post({
          param: { threadId: thread.id },
          json: { resolved: thread.resolvedAt === null },
        }),
      "Could not resolve.",
    );
    if (ok) {
      setCollapsed((prev) => ({ ...prev, [thread.id]: thread.resolvedAt === null }));
      void reload();
    }
  }

  async function removeThread(threadId: string) {
    const ok = await readOutcome(
      () => apiClient().api.comments.threads[":threadId"].$delete({ param: { threadId } }),
      "Could not delete.",
    );
    if (ok) void reload();
  }

  async function saveEdit(commentId: string) {
    const body = editText.trim();
    if (body.length === 0) return;
    const ok = await readOutcome(
      () =>
        apiClient().api.comments.comments[":commentId"].$patch({
          param: { commentId },
          json: { body },
        }),
      "Could not edit.",
    );
    if (!ok) return;
    setEditing(null);
    void reload();
  }

  async function removeComment(commentId: string) {
    const ok = await readOutcome(
      () => apiClient().api.comments.comments[":commentId"].$delete({ param: { commentId } }),
      "Could not delete.",
    );
    if (ok) void reload();
  }

  function isCollapsed(thread: CommentThreadRecord): boolean {
    return collapsed[thread.id] ?? thread.resolvedAt !== null;
  }

  function toggleCollapse(threadId: string, resolved: boolean) {
    setCollapsed((prev) => {
      const current = prev[threadId] ?? resolved;
      return { ...prev, [threadId]: !current };
    });
  }

  function authorOf(comment: CommentRecord): { name: string; image: string | null } {
    if (
      currentUser !== null &&
      currentUser !== undefined &&
      currentUser.userId === comment.authorUserId
    ) {
      return { name: currentUser.name, image: currentUser.image };
    }
    return { name: comment.authorUserId, image: null };
  }

  if (loading) return <p className="text-sm text-muted-foreground">Loading comments…</p>;

  return (
    <div className="space-y-4" data-testid={`comments-panel-${surface}`}>
      {error !== null && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {threads.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
      {threads.map((thread) => {
        const outdated = threadStates[thread.id] === "outdated";
        const active = activeThreadId === thread.id;
        const collapsedState = isCollapsed(thread);
        return (
          <div
            key={thread.id}
            ref={(element) => {
              if (element === null) cards.current.delete(thread.id);
              else cards.current.set(thread.id, element);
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
                  aria-expanded={!collapsedState}
                  aria-label={collapsedState ? "Expand thread" : "Collapse thread"}
                  onClick={() => toggleCollapse(thread.id, thread.resolvedAt !== null)}
                >
                  {collapsedState ? (
                    <ChevronRight className="size-4" />
                  ) : (
                    <ChevronDown className="size-4" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="link"
                  className="doc-comment-anchor h-auto p-0 text-left text-sm font-medium underline-offset-4 hover:underline"
                  onClick={() => {
                    setActiveThreadId(thread.id);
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
                    void toggleResolve(thread);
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
                    void removeThread(thread.id);
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!!outdated && (
                <span
                  className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                  data-testid="comment-outdated"
                >
                  Outdated
                </span>
              )}
              {thread.resolvedAt !== null && (
                <span className="text-xs text-muted-foreground">Resolved</span>
              )}
            </div>
            {!collapsedState && (
              <>
                {(commentsByThread[thread.id] ?? []).map((comment: CommentRecord) => {
                  const author = authorOf(comment);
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
                        {editing === comment.id ? (
                          <div className="flex gap-2">
                            <Input
                              aria-label="Edit comment"
                              className="flex-1 rounded border border-border px-2 py-1 text-sm"
                              value={editText}
                              onChange={(e) => setEditText(e.target.value)}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs"
                              onClick={() => {
                                void saveEdit(comment.id);
                              }}
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs"
                              onClick={() => setEditing(null)}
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
                                onClick={() => {
                                  setEditing(comment.id);
                                  setEditText(comment.body);
                                }}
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
                                  void removeComment(comment.id);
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
                })}
                <div className="flex gap-2">
                  <Input
                    aria-label="Reply to thread"
                    className="flex-1 rounded border border-border px-2 py-1 text-sm"
                    placeholder="Reply…"
                    value={replyText[thread.id] ?? ""}
                    onChange={(e) =>
                      setReplyText((prev) => ({ ...prev, [thread.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void createReply(thread.id);
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      void createReply(thread.id);
                    }}
                  >
                    Reply
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
