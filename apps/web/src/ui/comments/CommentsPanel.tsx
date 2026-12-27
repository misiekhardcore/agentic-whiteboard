"use client";

import { useState } from "react";

import { useComments, type CommentRecord, type CommentThreadRecord } from "./useComments";

import { apiClient, apiOutcome } from "@/src/api/client";

export function CommentsPanel({
  workspaceId,
  surface,
  onNavigate,
}: {
  workspaceId: string;
  surface: "document" | "canvas";
  onNavigate?: (thread: CommentThreadRecord) => void;
}) {
  const { threads, commentsByThread, loading, reload } = useComments(workspaceId, surface);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  async function createReply(threadId: string) {
    const body = replyText[threadId]?.trim();
    if (!body) return;
    await apiOutcome(
      () =>
        apiClient().api.comments.threads[":threadId"].replies.$post({
          param: { threadId },
          json: { body },
        }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not reply.",
    );
    setReplyText((prev) => ({ ...prev, [threadId]: "" }));
    void reload();
  }

  async function toggleResolve(thread: CommentThreadRecord) {
    await apiOutcome(
      () =>
        apiClient().api.comments.threads[":threadId"].resolve.$post({
          param: { threadId: thread.id },
          json: { resolved: thread.resolvedAt === null },
        }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not resolve.",
    );
    void reload();
  }

  async function removeThread(threadId: string) {
    await apiOutcome(
      () => apiClient().api.comments.threads[":threadId"].$delete({ param: { threadId } }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not delete.",
    );
    void reload();
  }

  async function saveEdit(commentId: string) {
    await apiOutcome(
      () =>
        apiClient().api.comments.comments[":commentId"].$patch({
          param: { commentId },
          json: { body: editText },
        }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not edit.",
    );
    setEditing(null);
    void reload();
  }

  async function removeComment(commentId: string) {
    await apiOutcome(
      () => apiClient().api.comments.comments[":commentId"].$delete({ param: { commentId } }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not delete.",
    );
    void reload();
  }

  if (loading) return <p className="text-sm text-muted-foreground">Loading comments…</p>;

  return (
    <div className="space-y-4" data-testid="comments-panel">
      {threads.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
      {threads.map((thread) => (
        <div
          key={thread.id}
          className="rounded-md border border-border p-3 space-y-2"
          data-testid="comment-thread"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="text-sm font-medium underline-offset-4 hover:underline"
              onClick={() => {
                onNavigate?.(thread);
              }}
            >
              {thread.anchorQuote}
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="text-xs text-muted-foreground"
                onClick={() => {
                  void toggleResolve(thread);
                }}
              >
                {thread.resolvedAt === null ? "Resolve" : "Reopen"}
              </button>
              <button
                type="button"
                className="text-xs text-destructive"
                onClick={() => {
                  void removeThread(thread.id);
                }}
              >
                Delete
              </button>
            </div>
          </div>
          {thread.resolvedAt !== null && <p className="text-xs text-muted-foreground">Resolved</p>}
          {(commentsByThread[thread.id] ?? []).map((comment: CommentRecord) => (
            <div key={comment.id} className="pl-2 border-l border-border space-y-1">
              {editing === comment.id ? (
                <div className="flex gap-2">
                  <input
                    className="flex-1 rounded border border-border px-2 py-1 text-sm"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="text-xs"
                    onClick={() => {
                      void saveEdit(comment.id);
                    }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm">{comment.body}</p>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="text-xs text-muted-foreground"
                      onClick={() => {
                        setEditing(comment.id);
                        setEditText(comment.body);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-xs text-destructive"
                      onClick={() => {
                        void removeComment(comment.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <input
              className="flex-1 rounded border border-border px-2 py-1 text-sm"
              placeholder="Reply…"
              value={replyText[thread.id] ?? ""}
              onChange={(e) => setReplyText((prev) => ({ ...prev, [thread.id]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") void createReply(thread.id);
              }}
            />
            <button
              type="button"
              className="text-xs"
              onClick={() => {
                void createReply(thread.id);
              }}
            >
              Reply
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
