"use client";

import type { CommentRecord, CommentThreadRecord } from "@v2/capabilities";
import { useEffect, useRef, useState } from "react";

import { useCommentFocus } from "./useCommentFocus";
import { useComments } from "./useComments";
import { useCommentAnchorStates } from "./useCommentStates";

import {
  deleteCommentAction,
  deleteCommentThreadAction,
  editCommentAction,
  replyCommentAction,
  resolveCommentThreadAction,
} from "@/app/(app)/workspaces/[id]/comment-actions";

export type CommentUser = { userId: string; name: string; image: string | null } | null;

export function useCommentsPanel(
  workspaceId: string,
  surface: "document" | "canvas",
  currentUser: CommentUser | undefined,
) {
  const { threads, commentsByThread, loading, reload } = useComments(workspaceId, surface);
  const { activeThreadId, setActiveThreadId } = useCommentFocus();
  const [editing, setEditing] = useState<string | null>(null);
  const threadStates = useCommentAnchorStates();
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const cards = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    if (activeThreadId === null) return;
    cards.current.get(activeThreadId)?.scrollIntoView({ block: "nearest" });
  }, [activeThreadId, threads]);

  async function applyOutcome(action: () => Promise<{ ok: boolean; error?: string }>) {
    const outcome = await action();
    if (!outcome.ok) {
      setError(outcome.error ?? "Request failed.");
      return false;
    }
    setError(null);
    return true;
  }

  async function createReply(threadId: string, body: string): Promise<boolean> {
    const text = body.trim();
    if (text.length === 0) return false;
    const ok = await applyOutcome(() => replyCommentAction(workspaceId, threadId, text));
    if (ok) void reload();
    return ok;
  }

  async function toggleResolve(thread: CommentThreadRecord) {
    const resolved = thread.resolvedAt === null;
    const ok = await applyOutcome(() =>
      resolveCommentThreadAction(workspaceId, thread.id, resolved),
    );
    if (ok) {
      setCollapsed((prev) => ({ ...prev, [thread.id]: resolved }));
      void reload();
    }
  }

  async function removeThread(threadId: string) {
    const ok = await applyOutcome(() => deleteCommentThreadAction(workspaceId, threadId));
    if (ok) void reload();
  }

  function beginEdit(comment: CommentRecord) {
    setEditing(comment.id);
  }

  function cancelEdit() {
    setEditing(null);
  }

  async function saveEdit(commentId: string, body: string): Promise<boolean> {
    const text = body.trim();
    if (text.length === 0) return false;
    const ok = await applyOutcome(() => editCommentAction(workspaceId, commentId, text));
    if (!ok) return false;
    setEditing(null);
    void reload();
    return true;
  }

  async function removeComment(commentId: string) {
    const ok = await applyOutcome(() => deleteCommentAction(workspaceId, commentId));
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
    editing,
    activeThreadId,
    setActiveThreadId,
    threadStates,
    cards,
    isCollapsed,
    toggleCollapse,
    beginEdit,
    cancelEdit,
    createReply,
    toggleResolve,
    removeThread,
    saveEdit,
    removeComment,
    authorOf,
  };
}
