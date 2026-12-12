import type { Editor } from "@tiptap/react";
import { useCallback, useRef } from "react";

import { MEDIA_IMAGE_NODE } from "./media-image";
import { uploadImage } from "./media-upload";

function imageFileOf(files: FileList | null | undefined): File | null {
  if (files === null || files === undefined) return null;

  for (const file of files) {
    if (file.type.startsWith("image/")) return file;
  }

  return null;
}

export function useMediaImages(workspaceId: string): {
  attach: (editor: Editor | null) => void;
  handlePaste: (view: Editor["view"], event: ClipboardEvent) => boolean;
  handleDrop: (view: Editor["view"], event: DragEvent, slice: unknown, moved: boolean) => boolean;
} {
  const editor = useRef<Editor | null>(null);

  const attach = useCallback((next: Editor | null) => {
    editor.current = next;
  }, []);

  const placeImage = useCallback(
    async (file: File, at: number) => {
      const target = editor.current;
      if (target === null) return;

      const uploadId = crypto.randomUUID();
      target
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
      const transaction = target.state.tr;
      let placed = false;

      target.state.doc.descendants((node, pos) => {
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

      if (placed) target.view.dispatch(transaction);
    },
    [workspaceId],
  );

  const handlePaste = useCallback(
    (view: Editor["view"], event: ClipboardEvent) => {
      if (!view.editable) return false;

      const file = imageFileOf(event.clipboardData?.files);
      if (file === null) return false;

      void placeImage(file, view.state.selection.from);
      return true;
    },
    [placeImage],
  );

  const handleDrop = useCallback(
    (view: Editor["view"], event: DragEvent, _slice: unknown, moved: boolean) => {
      if (!view.editable || moved) return false;

      const file = imageFileOf(event.dataTransfer?.files);
      if (file === null) return false;

      const at =
        view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ??
        view.state.selection.from;
      void placeImage(file, at);
      return true;
    },
    [placeImage],
  );

  return { attach, handlePaste, handleDrop };
}
