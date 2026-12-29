"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { useCommentSurface } from "@/src/ui/comments/useCommentSurface";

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
  const followRef = useRef<(threadId: string) => void>(() => {});
  const surface = useCommentSurface({
    workspaceId,
    kind: "canvas",
    follow: (threadId) => followRef.current(threadId),
  });
  const follow = useCallback(() => {
    container?.scrollIntoView({ block: "nearest" });
  }, [container]);
  useEffect(() => {
    followRef.current = follow;
  }, [follow]);

  const draftState = surface.draftState;
  const [draft, setDraft] = useState<CanvasDraftPin | null>(null);

  useEffect(() => {
    if (editor === null) return;
    const bump = () => surface.bump();
    const stop = editor.store.listen(bump);
    window.addEventListener("resize", bump);
    surface.bump();
    return () => {
      stop();
      window.removeEventListener("resize", bump);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, surface.bump]);

  useEffect(() => {
    const shapes = editor === null ? [] : canvasShapes(editor);
    for (const thread of surface.threads) {
      const anchor = canvasAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveCanvasAnchor(shapes, anchor).state);
    }
  }, [surface.threads, editor, surface.revision]);

  function toggleCommentsMode() {
    surface.toggleCommentsMode();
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
      for (const thread of surface.threads) {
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
    threads: surface.threads,
    commentsMode: surface.commentsMode,
    toggleCommentsMode,
    draft,
    draftBody: draftState.body,
    setDraftBody: draftState.setBody,
    commentError: draftState.error,
    activeThreadId: surface.activeThreadId,
    setActiveThreadId: surface.setActiveThreadId,
    pins,
    openDraft,
    startCommentFromSelection,
    submitDraft,
    cancelDraft,
  };
}
