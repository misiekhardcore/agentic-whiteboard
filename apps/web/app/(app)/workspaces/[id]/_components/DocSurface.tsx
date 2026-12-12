"use client";

import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type * as Y from "yjs";

import { BlockIdentity } from "./BlockIdentity";
import { DocToolbar } from "./DocToolbar";

import { MEDIA_IMAGE_NODE, MediaImage } from "@/src/ui/doc/media-image";
import { uploadImage } from "@/src/ui/doc/media-upload";

function imageFileOf(files: FileList | null | undefined): File | null {
  if (files === null || files === undefined) return null;

  for (const file of files) {
    if (file.type.startsWith("image/")) return file;
  }

  return null;
}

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
  const importImage = useRef<(file: File, at: number) => void>(() => {});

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
        handlePaste: (view, event) => {
          if (!view.editable) return false;

          const file = imageFileOf(event.clipboardData?.files);
          if (file === null) return false;

          importImage.current(file, view.state.selection.from);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (!view.editable || moved) return false;

          const file = imageFileOf(event.dataTransfer?.files);
          if (file === null) return false;

          const at =
            view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ??
            view.state.selection.from;
          importImage.current(file, at);
          return true;
        },
      },
    },
    [ydoc],
  );

  const placeImage = useCallback(
    async (file: File, at: number) => {
      if (editor === null) return;

      const uploadId = crypto.randomUUID();
      editor
        .chain()
        .focus()
        .insertContentAt(at, {
          type: MEDIA_IMAGE_NODE,
          attrs: {
            blockId: `block_${uploadId}`,
            uploadId,
            alt: file.name,
            state: "uploading",
          },
        })
        .run();

      const result = await uploadImage({ file, workspaceId });
      const transaction = editor.state.tr;
      let placed = false;

      editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== MEDIA_IMAGE_NODE || node.attrs.uploadId !== uploadId) return;
        placed = true;
        transaction.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          mediaId: result.ok ? result.id : null,
          src: result.ok ? result.url : null,
          state: result.ok ? "ready" : "refused",
          message: result.ok ? "" : result.error,
        });
      });

      if (placed) editor.view.dispatch(transaction);
    },
    [editor, workspaceId],
  );

  useEffect(() => {
    importImage.current = (file, at) => {
      void placeImage(file, at);
    };
  }, [placeImage]);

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
