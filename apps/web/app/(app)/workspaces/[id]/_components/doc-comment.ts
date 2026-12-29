"use client";

import type { Editor } from "@tiptap/react";
import type { CommentThreadRecord } from "@v2/capabilities";
import type * as Y from "yjs";

import { createDocAnchor, documentAnchorOf, resolveDocAnchor } from "@/src/ui/comments/anchors";

const commentMarkerOffset = 8;

export type DocCommentDraft = {
  blockId: string;
  anchorStart: string;
  anchorEnd: string;
  quote: string;
  top: number;
};

export type CommentMarker = {
  threadId: string;
  quote: string;
  top: number;
};

export function startDocComment(
  editor: Editor,
  ydoc: Y.Doc,
  commentsBox: HTMLDivElement | null,
): { draft: DocCommentDraft | null; error: string | null } {
  const { from, to } = editor.state.selection;
  const $from = editor.state.doc.resolve(from);
  let blockId: string | null = null;
  let blockPos = 0;
  let blockDepth = 0;
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    const node = $from.node(depth);
    const id: unknown = node.attrs?.blockId;
    if (typeof id === "string" && id.length > 0) {
      blockId = id;
      blockPos = $from.before(depth);
      blockDepth = depth;
      break;
    }
  }
  if (blockId === null) {
    return { draft: null, error: "Comments need a block." };
  }
  const $to = editor.state.doc.resolve(to);
  if ($to.depth < blockDepth || $to.before(blockDepth) !== blockPos) {
    return { draft: null, error: "Selection must stay in one block." };
  }
  const blockStart = blockPos + 1;
  const fromOffset = from - blockStart;
  const toOffset = to - blockStart;
  if (fromOffset < 0 || toOffset < fromOffset) {
    return { draft: null, error: "Selection must stay in one block." };
  }
  const quote = editor.state.doc.textBetween(from, to, " ");
  let anchor: ReturnType<typeof createDocAnchor>;
  try {
    anchor = createDocAnchor(ydoc, { blockId, from: fromOffset, to: toOffset });
  } catch {
    return { draft: null, error: "Could not anchor the comment." };
  }
  const coords = editor.view.coordsAtPos(from);
  const top =
    commentsBox === null
      ? 0
      : coords.bottom - commentsBox.getBoundingClientRect().top + commentMarkerOffset;
  return {
    draft: {
      blockId: anchor.blockId,
      anchorStart: anchor.start,
      anchorEnd: anchor.end,
      quote,
      top,
    },
    error: null,
  };
}

export function blockContentPositions(editor: Editor): Map<string, number> {
  const positions = new Map<string, number>();
  editor.state.doc.descendants((node, pos) => {
    const id: unknown = node.attrs?.blockId;
    if (typeof id === "string" && id.length > 0 && !positions.has(id)) {
      positions.set(id, pos + 1);
    }
  });
  return positions;
}

export function docAnchorRange(
  editor: Editor,
  ydoc: Y.Doc,
  thread: CommentThreadRecord,
  positions: Map<string, number>,
): { from: number; to: number } | null {
  const anchor = documentAnchorOf(thread);
  if (anchor === null) return null;
  const resolution = resolveDocAnchor(ydoc, anchor);
  if (resolution.state !== "live") return null;
  const start = positions.get(anchor.blockId);
  if (start === undefined) return null;
  const limit = editor.state.doc.content.size;
  const from = Math.min(start + resolution.from, limit);
  const to = Math.min(start + resolution.to, limit);
  if (to < from) return null;
  return { from, to };
}

export function docCommentMarkers(
  editor: Editor,
  ydoc: Y.Doc,
  threads: readonly CommentThreadRecord[],
  commentsBox: HTMLDivElement,
): CommentMarker[] {
  const positions = blockContentPositions(editor);
  const rect = commentsBox.getBoundingClientRect();
  const markers: CommentMarker[] = [];
  for (const thread of threads) {
    const range = docAnchorRange(editor, ydoc, thread, positions);
    if (range === null) continue;
    const coords = editor.view.coordsAtPos(range.from);
    markers.push({
      threadId: thread.id,
      quote: thread.anchorQuote,
      top: coords.top - rect.top,
    });
  }
  return markers;
}
