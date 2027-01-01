"use client";

import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";

import {
  blockContentPositions,
  docAnchorRange,
  docCommentMarkers,
  startDocComment,
  type DocCommentDraft,
} from "./doc-comment";

import { documentAnchorOf, resolveDocAnchor } from "@/src/ui/comments/anchors";
import { commentHighlightKey } from "@/src/ui/comments/comment-highlight";
import { reportCommentState } from "@/src/ui/comments/comment-store";
import { useCommentSurface } from "@/src/ui/comments/useCommentSurface";

export function useDocComments({
  workspaceId,
  editor,
  ydoc,
}: {
  workspaceId: string;
  editor: Editor | null;
  ydoc: Y.Doc;
}) {
  const followRef = useRef<(threadId: string) => void>(() => {});
  const surface = useCommentSurface({
    workspaceId,
    kind: "document",
    follow: (threadId) => followRef.current(threadId),
  });
  const follow = useCallback(
    (threadId: string) => {
      if (editor === null) return;
      const thread = surface.threads.find((candidate) => candidate.id === threadId);
      if (thread === undefined) return;
      const positions = blockContentPositions(editor);
      const range = docAnchorRange(editor, ydoc, thread, positions);
      if (range === null) return;
      editor.chain().focus().setTextSelection(range).scrollIntoView().run();
    },
    [editor, surface.threads, ydoc],
  );
  useEffect(() => {
    followRef.current = follow;
  }, [follow]);

  const draftState = surface.draftState;
  const [draft, setDraft] = useState<DocCommentDraft | null>(null);
  const [commentsBox, setCommentsBox] = useState<HTMLDivElement | null>(null);
  const highlightedRanges = useRef("");

  useEffect(() => {
    if (editor === null) return;
    const bump = () => surface.bump();
    ydoc.on("update", bump);
    editor.on("update", bump);
    window.addEventListener("resize", bump);
    return () => {
      ydoc.off("update", bump);
      editor.off("update", bump);
      window.removeEventListener("resize", bump);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, ydoc, surface.bump]);

  useEffect(() => {
    for (const thread of surface.threads) {
      const anchor = documentAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveDocAnchor(ydoc, anchor).state);
    }
  }, [surface.threads, ydoc, surface.revision]);

  useEffect(() => {
    if (editor === null) return;
    const positions = blockContentPositions(editor);
    const ranges: { from: number; to: number }[] = [];
    for (const thread of surface.threads) {
      if (thread.resolvedAt !== null) continue;
      const range = docAnchorRange(editor, ydoc, thread, positions);
      if (range !== null && range.to > range.from) ranges.push(range);
    }
    const next = ranges.map((range) => `${range.from}:${range.to}`).join("|");
    if (next === highlightedRanges.current) return;
    highlightedRanges.current = next;
    editor.view.dispatch(editor.state.tr.setMeta(commentHighlightKey, ranges));
  }, [editor, surface.threads, ydoc, surface.revision]);

  function startComment() {
    if (editor === null) return;
    const result = startDocComment(editor, ydoc, commentsBox);
    if (result.error !== null) {
      draftState.setError(result.error);
      return;
    }
    if (result.draft === null) return;
    draftState.reset();
    setDraft(result.draft);
  }

  async function submitDraft() {
    if (draft === null) return;
    const ok = await draftState.submit({
      blockId: draft.blockId,
      anchorStart: draft.anchorStart,
      anchorEnd: draft.anchorEnd,
      anchorQuote: draft.quote,
    });
    if (ok) setDraft(null);
  }

  function cancelDraft() {
    setDraft(null);
    draftState.reset();
  }

  const markers =
    editor === null || commentsBox === null
      ? []
      : docCommentMarkers(editor, ydoc, surface.threads, commentsBox);

  function toggleCommentsMode() {
    surface.toggleCommentsMode();
  }

  return {
    threads: surface.threads,
    commentsMode: surface.commentsMode,
    toggleCommentsMode,
    draft,
    draftBody: draftState.body,
    setDraftBody: draftState.setBody,
    commentError: draftState.error,
    activeThreadId: surface.activeThreadId,
    setActiveThreadId: surface.setActiveThreadId,
    markers,
    attachCommentsBox: setCommentsBox,
    startComment,
    submitDraft,
    cancelDraft,
  };
}
