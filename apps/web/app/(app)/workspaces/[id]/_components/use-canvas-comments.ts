"use client";

import { useCallback, useEffect, useState } from "react";
import type { Editor } from "tldraw";

import {
  canvasDraftFromClick,
  canvasDraftFromSelection,
  type CanvasDraftPin,
} from "./canvas-comment";

import {
  canvasAnchorOf,
  normalizeShapeId,
  resolveCanvasAnchor,
  type CanvasShape,
} from "@/src/ui/comments/anchors";
import { reportCommentState } from "@/src/ui/comments/comment-store";
import { useCommentDraft } from "@/src/ui/comments/useCommentDraft";
import { useCommentFocus } from "@/src/ui/comments/useCommentFocus";
import { useComments } from "@/src/ui/comments/useComments";

type CanvasPin = {
  threadId: string;
  quote: string;
  left: number;
  top: number;
};

function canvasShapes(editor: Editor): CanvasShape[] {
  const shapes: CanvasShape[] = [];
  for (const shape of editor.getCurrentPageShapes()) {
    const bounds = editor.getShapePageBounds(shape.id);
    if (bounds === undefined) continue;
    shapes.push({
      id: normalizeShapeId(String(shape.id)),
      x: bounds.x,
      y: bounds.y,
      w: bounds.w,
      h: bounds.h,
    });
  }
  return shapes;
}

export function useCanvasComments({
  workspaceId,
  editor,
  container,
}: {
  workspaceId: string;
  editor: Editor | null;
  container: HTMLDivElement | null;
}) {
  const { threads, reload } = useComments(workspaceId, "canvas");
  const draftState = useCommentDraft(workspaceId, "canvas", reload);
  const [commentsMode, setCommentsMode] = useState(false);
  const [draft, setDraft] = useState<CanvasDraftPin | null>(null);
  const [version, setVersion] = useState(0);

  const follow = useCallback(() => {
    container?.scrollIntoView({ block: "nearest" });
  }, [container]);
  const { activeThreadId, setActiveThreadId } = useCommentFocus(follow);

  useEffect(() => {
    if (editor === null) return;
    const bump = () => setVersion((value) => value + 1);
    const stop = editor.store.listen(bump);
    window.addEventListener("resize", bump);
    bump();
    return () => {
      stop();
      window.removeEventListener("resize", bump);
    };
  }, [editor]);

  useEffect(() => {
    const shapes = editor === null ? [] : canvasShapes(editor);
    for (const thread of threads) {
      const anchor = canvasAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveCanvasAnchor(shapes, anchor).state);
    }
  }, [threads, editor, version]);

  function toggleCommentsMode() {
    setCommentsMode((value) => !value);
    setDraft(null);
    draftState.reset();
  }

  function openDraft(click: { clientX: number; clientY: number }) {
    if (editor === null) return;
    draftState.reset();
    setDraft(canvasDraftFromClick(editor, container, click));
  }

  function startCommentFromSelection() {
    if (editor === null) return;
    draftState.reset();
    setDraft(canvasDraftFromSelection(editor, container));
  }

  async function submitDraft() {
    if (draft === null) return;
    const ok = await draftState.submit({
      shapeId: draft.shapeId,
      anchorX: draft.anchorX,
      anchorY: draft.anchorY,
      anchorQuote: draft.quote,
    });
    if (ok) setDraft(null);
  }

  function cancelDraft() {
    setDraft(null);
    draftState.reset();
  }

  const pins: CanvasPin[] = [];
  if (editor !== null) {
    const box = container?.getBoundingClientRect();
    if (box !== undefined) {
      const shapes = canvasShapes(editor);
      for (const thread of threads) {
        const anchor = canvasAnchorOf(thread);
        if (anchor === null) continue;
        const resolution = resolveCanvasAnchor(shapes, anchor);
        if (resolution.state !== "live") continue;
        const screen = editor.pageToScreen({ x: resolution.x, y: resolution.y });
        pins.push({
          threadId: thread.id,
          quote: thread.anchorQuote,
          left: screen.x - box.left,
          top: screen.y - box.top,
        });
      }
    }
  }

  return {
    threads,
    commentsMode,
    toggleCommentsMode,
    draft,
    draftBody: draftState.body,
    setDraftBody: draftState.setBody,
    commentError: draftState.error,
    activeThreadId,
    setActiveThreadId,
    pins,
    openDraft,
    startCommentFromSelection,
    submitDraft,
    cancelDraft,
  };
}
