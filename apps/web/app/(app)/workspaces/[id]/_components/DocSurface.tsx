"use client";

import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type * as Y from "yjs";

import { BlockIdentity } from "./BlockIdentity";
import { DocToolbar } from "./DocToolbar";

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
        <DocToolbar editor={editor} readOnly={readOnly} />
        <div className="doc-bar-side">{children}</div>
      </div>
      <div className="doc-editor flex-1">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
