"use client";

import type { Editor } from "@tiptap/react";
import type * as Y from "yjs";

import { createDocAnchor } from "@/src/ui/comments/anchors";

export type DocCommentDraft = {
  blockId: string;
  anchorStart: string;
  anchorEnd: string;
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
    commentsBox === null ? 0 : coords.bottom - commentsBox.getBoundingClientRect().top + 8;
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
