"use client";

import { useCallback, useState } from "react";

import { useCommentDraft } from "./useCommentDraft";
import { useCommentFocus } from "./useCommentFocus";
import { useComments } from "./useComments";

export function useCommentSurface({
  workspaceId,
  kind,
  follow,
}: {
  workspaceId: string;
  kind: "document" | "canvas";
  follow: (threadId: string) => void;
}) {
  const { threads, reload } = useComments(workspaceId, kind);
  const draftState = useCommentDraft(workspaceId, kind, reload);
  const [commentsMode, setCommentsMode] = useState(false);
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((value) => value + 1), []);
  const { activeThreadId, setActiveThreadId } = useCommentFocus(follow);

  const toggleCommentsMode = useCallback(() => {
    setCommentsMode((value) => !value);
  }, []);

  return {
    threads,
    reload,
    draftState,
    commentsMode,
    setCommentsMode,
    toggleCommentsMode,
    revision,
    bump,
    activeThreadId,
    setActiveThreadId,
  };
}
