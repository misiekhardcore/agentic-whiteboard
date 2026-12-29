"use client";

import type { CommentRecord, CommentThreadRecord } from "@v2/capabilities";
import { useEffect, useRef, useState } from "react";

import { deleteComment, deleteThread, editComment, replyToThread, resolveThread } from "./api";
import { onCommentState } from "./events";
import type { CommentAnchorState } from "./events";
import { useCommentFocus } from "./useCommentFocus";
import { useComments } from "./useComments";

export type CommentUser = { userId: string; name: string; image: string | null } | null;

export function useCommentsPanel(
  workspaceId: string,
  surface: "document" | "canvas",
  currentUser: CommentUser | undefined,
) {
  const { threads, commentsByThread, loading, reload } = useComments(workspaceId, surface);
  const { activeThreadId, setActiveThreadId } = useCommentFocus();
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [threadStates, setThreadStates] = useState<Record<string, CommentAnchorState>>({});
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const cards = useRef(new Map<string, HTMLDivElement>());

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

  async function applyOutcome(promise: Promise<{ ok: boolean; error?: string }>): Promise<boolean> {
    const outcome = await promise;
    if (!outcome.ok) {
      setError(outcome.error ?? "Request failed.");
      return false;
    }
    setError(null);
    return true;
  }

  async function createReply(threadId: string) {
    const body = replyText[threadId]?.trim();
    if (body === undefined || body.length === 0) return;
    const ok = await applyOutcome(replyToThread(threadId, body));
    if (!ok) return;
    setReplyText((prev) => ({ ...prev, [threadId]: "" }));
    void reload();
  }

  async function toggleResolve(thread: CommentThreadRecord) {
    const ok = await applyOutcome(resolveThread(thread.id, thread.resolvedAt === null));
    if (ok) {
      setCollapsed((prev) => ({ ...prev, [thread.id]: thread.resolvedAt === null }));
      void reload();
    }
  }

  async function removeThread(threadId: string) {
    const ok = await applyOutcome(deleteThread(threadId));
    if (ok) void reload();
  }

  function beginEdit(comment: CommentRecord) {
    setEditing(comment.id);
    setEditText(comment.body);
  }

  async function saveEdit(commentId: string) {
    const body = editText.trim();
    if (body.length === 0) return;
    const ok = await applyOutcome(editComment(commentId, body));
    if (!ok) return;
    setEditing(null);
    void reload();
  }

  async function removeComment(commentId: string) {
    const ok = await applyOutcome(deleteComment(commentId));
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
    if (currentUser != null && currentUser.userId === comment.authorUserId) {
      return { name: currentUser.name, image: currentUser.image };
    }
    return { name: comment.authorUserId, image: null };
  }

  return {
    threads,
    commentsByThread,
    loading,
    error,
    replyText,
    setReplyText,
    editing,
    editText,
    setEditText,
    setEditing,
    activeThreadId,
    setActiveThreadId,
    threadStates,
    cards,
    isCollapsed,
    toggleCollapse,
    beginEdit,
    createReply,
    toggleResolve,
    removeThread,
    saveEdit,
    removeComment,
    authorOf,
  };
}
