"use client";

import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type * as Y from "yjs";

import { BlockIdentity } from "./BlockIdentity";
import { DocToolbar } from "./DocToolbar";

import { apiClient, apiOutcome } from "@/src/api/client";
import { createDocAnchor } from "@/src/ui/comments/anchors";
import { MediaImage } from "@/src/ui/doc/media-image";
import { useMediaImages } from "@/src/ui/doc/use-media-images";

export function DocSurface({
  ydoc,
  workspaceId,
  readOnly,
  children,
}: {
  ydoc: Y.Doc;
  workspaceId: string;
  readOnly: boolean;
  children: ReactNode;
}) {
  const [, setTransactionTick] = useState(0);
  const media = useMediaImages(workspaceId);

  async function addComment() {
    if (editor === null) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      window.alert("Select some text first.");
      return;
    }
    const $from = editor.state.doc.resolve(from);
    let blockId: string | null = null;
    let blockPos = 0;
    for (let depth = $from.depth; depth >= 0; depth -= 1) {
      const node = $from.node(depth);
      const id: unknown = node.attrs?.blockId;
      if (typeof id === "string" && id.length > 0) {
        blockId = id;
        blockPos = $from.before(depth);
        break;
      }
    }
    if (blockId === null) {
      window.alert("Comments need a block.");
      return;
    }
    const blockStart = blockPos + 1;
    const fromOffset = from - blockStart;
    const toOffset = to - blockStart;
    if (fromOffset < 0 || toOffset < fromOffset) {
      window.alert("Selection must stay in one block.");
      return;
    }
    const quote = editor.state.doc.textBetween(from, to);
    let anchor: ReturnType<typeof createDocAnchor> | null = null;
    try {
      anchor = createDocAnchor(ydoc, { blockId, from: fromOffset, to: toOffset });
    } catch {
      window.alert("Could not anchor the comment.");
      return;
    }
    if (anchor === null) return;
    const body = window.prompt("Comment");
    if (body === null || body.trim().length === 0) return;
    await apiOutcome(
      () =>
        apiClient().api.comments.threads.$post({
          json: {
            workspaceId,
            surface: "document",
            blockId: anchor.blockId,
            anchorStart: anchor.start,
            anchorEnd: anchor.end,
            anchorQuote: quote,
            body: body.trim(),
          },
        }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not add the comment.",
    );
  }

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ undoRedo: false }),
        BlockIdentity,
        MediaImage,
        Collaboration.configure({ document: ydoc }),
      ],
      editable: !readOnly,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: "doc-body prose-article", "aria-label": "Document" },
        handlePaste: media.handlePaste,
        handleDrop: media.handleDrop,
      },
    },
    [ydoc],
  );

  useEffect(() => {
    media.attach(editor);
  }, [editor, media]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (editor === null) return;

    const update = () => setTransactionTick((tick) => tick + 1);
    editor.on("transaction", update);
    editor.on("selectionUpdate", update);

    return () => {
      editor.off("transaction", update);
      editor.off("selectionUpdate", update);
    };
  }, [editor]);

  return (
    <div className="flex flex-col">
      <div className="doc-bar flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <DocToolbar editor={editor} readOnly={readOnly} />
          {!readOnly && (
            <button
              type="button"
              className="doc-tool rounded px-2 py-1 text-sm hover:bg-muted"
              onClick={() => void addComment()}
            >
              Comment
            </button>
          )}
        </div>
        <div className="doc-bar-side">{children}</div>
      </div>
      <div className="doc-editor flex-1">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
