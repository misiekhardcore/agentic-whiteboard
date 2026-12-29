"use client";

import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";

import { commentHighlightKey } from "./comment-highlight";
import {
  blockContentPositions,
  docAnchorRange,
  docCommentMarkers,
  startDocComment,
  type DocCommentDraft,
} from "./doc-comment";

import { documentAnchorOf, resolveDocAnchor } from "@/src/ui/comments/anchors";
import { reportCommentState } from "@/src/ui/comments/comment-store";
import { useCommentDraft } from "@/src/ui/comments/useCommentDraft";
import { useCommentFocus } from "@/src/ui/comments/useCommentFocus";
import { useComments } from "@/src/ui/comments/useComments";

export function useDocComments({
  workspaceId,
  editor,
  ydoc,
}: {
  workspaceId: string;
  editor: Editor | null;
  ydoc: Y.Doc;
}) {
  const { threads, reload } = useComments(workspaceId, "document");
  const draftState = useCommentDraft(workspaceId, "document", reload);
  const [commentsMode, setCommentsMode] = useState(false);
  const [draft, setDraft] = useState<DocCommentDraft | null>(null);
  const [commentsBox, setCommentsBox] = useState<HTMLDivElement | null>(null);
  const [version, setVersion] = useState(0);
  const highlightedRanges = useRef("");

  const follow = useCallback(
    (threadId: string) => {
      if (editor === null) return;
      const thread = threads.find((candidate) => candidate.id === threadId);
      if (thread === undefined) return;
      const positions = blockContentPositions(editor);
      const range = docAnchorRange(editor, ydoc, thread, positions);
      if (range === null) return;
      editor.chain().focus().setTextSelection(range).scrollIntoView().run();
    },
    [editor, threads, ydoc],
  );
  const { activeThreadId, setActiveThreadId } = useCommentFocus(follow);

  useEffect(() => {
    if (editor === null) return;
    const bump = () => setVersion((value) => value + 1);
    ydoc.on("update", bump);
    editor.on("update", bump);
    window.addEventListener("resize", bump);
    return () => {
      ydoc.off("update", bump);
      editor.off("update", bump);
      window.removeEventListener("resize", bump);
    };
  }, [editor, ydoc]);

  useEffect(() => {
    for (const thread of threads) {
      const anchor = documentAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveDocAnchor(ydoc, anchor).state);
    }
  }, [threads, ydoc, version]);

  useEffect(() => {
    if (editor === null) return;
    const positions = blockContentPositions(editor);
    const ranges: { from: number; to: number }[] = [];
    for (const thread of threads) {
      if (thread.resolvedAt !== null) continue;
      const range = docAnchorRange(editor, ydoc, thread, positions);
      if (range !== null && range.to > range.from) ranges.push(range);
    }
    const next = ranges.map((range) => `${range.from}:${range.to}`).join("|");
    if (next === highlightedRanges.current) return;
    highlightedRanges.current = next;
    editor.view.dispatch(editor.state.tr.setMeta(commentHighlightKey, ranges));
  }, [editor, threads, ydoc, version]);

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
      : docCommentMarkers(editor, ydoc, threads, commentsBox);

  return {
    threads,
    commentsMode,
    toggleCommentsMode: () => setCommentsMode((value) => !value),
    draft,
    draftBody: draftState.body,
    setDraftBody: draftState.setBody,
    commentError: draftState.error,
    activeThreadId,
    setActiveThreadId,
    markers,
    attachCommentsBox: setCommentsBox,
    startComment,
    submitDraft,
    cancelDraft,
  };
}
