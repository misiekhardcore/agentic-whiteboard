"use client";

import { Button } from "@konopskidev/ui/components/button";
import Collaboration from "@tiptap/extension-collaboration";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { MessageCircle } from "lucide-react";
import { useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import type * as Y from "yjs";

import { BlockIdentity } from "./BlockIdentity";
import { DocToolbar } from "./DocToolbar";
import { useDocComments } from "./use-doc-comments";

import { CommentHighlight } from "@/src/ui/comments/comment-highlight";
import { focusCommentThread } from "@/src/ui/comments/comment-store";
import { CommentComposer } from "@/src/ui/comments/CommentComposer";
import { contentMediaUrl } from "@/src/ui/content/access";
import { useContentAccess } from "@/src/ui/content/ContentAccessContext";
import { MediaImage } from "@/src/ui/doc/media-image";
import { useMediaImages } from "@/src/ui/doc/use-media-images";
import { ErrorText } from "@/src/ui/errors/ErrorText";
import { IconButton } from "@/src/ui/IconButton";

export function DocSurface({
  ydoc,
  readOnly,
  children,
}: {
  ydoc: Y.Doc;
  readOnly: boolean;
  children: ReactNode;
}) {
  const access = useContentAccess();
  const workspaceId = access.workspaceId;
  const media = useMediaImages(workspaceId);
  const mediaImage = useMemo(
    () => MediaImage.configure({ mediaUrl: (mediaId) => contentMediaUrl(access, mediaId) }),
    [access],
  );

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ undoRedo: false }),
        TableKit,
        BlockIdentity,
        mediaImage,
        CommentHighlight,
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
    [mediaImage, ydoc],
  );

  const {
    commentsMode,
    toggleCommentsMode,
    draft,
    draftBody,
    setDraftBody,
    commentError,
    activeThreadId,
    setActiveThreadId,
    markers,
    attachCommentsBox,
    startComment,
    submitDraft,
    cancelDraft,
  } = useDocComments({ workspaceId, editor, ydoc });

  useEffect(() => {
    media.attach(editor);
  }, [editor, media]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  return (
    <div className="flex flex-col">
      <div className="doc-bar flex flex-col gap-2 border-b border-border bg-muted/40 px-3 py-2">
        <div className="doc-bar-status flex flex-wrap items-center justify-end gap-3">
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <DocToolbar editor={editor} readOnly={readOnly} />
          <Button
            type="button"
            variant={commentsMode ? "secondary" : "ghost"}
            size="sm"
            className="doc-tool"
            aria-pressed={commentsMode}
            data-testid="comments-mode-toggle"
            disabled={readOnly || editor === null}
            onClick={toggleCommentsMode}
          >
            Comments
          </Button>
          {!readOnly && !!commentsMode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="doc-tool"
              data-testid="add-comment"
              onMouseDown={(event) => event.preventDefault()}
              onClick={startComment}
            >
              Comment
            </Button>
          )}
        </div>
      </div>
      {commentError !== null && (
        <div className="px-3 py-1">
          <ErrorText>{commentError}</ErrorText>
        </div>
      )}
      <div ref={attachCommentsBox} className="doc-editor relative flex-1">
        <EditorContent editor={editor} />
        {markers.map((marker) => (
          <IconButton
            key={marker.threadId}
            type="button"
            className={
              activeThreadId === marker.threadId
                ? "doc-comment-marker absolute right-1 z-10 flex size-5 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground shadow ring-2 ring-ring"
                : "doc-comment-marker absolute right-1 z-10 flex size-5 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground shadow"
            }
            style={{ top: marker.top }}
            label={`Open comment: ${marker.quote}`}
            data-testid="comment-marker"
            data-thread-id={marker.threadId}
            onClick={() => {
              setActiveThreadId(marker.threadId);
              focusCommentThread(marker.threadId);
            }}
          >
            <MessageCircle className="size-3.5" />
          </IconButton>
        ))}
        {draft !== null && (
          <CommentComposer
            className="doc-comment-composer absolute right-8 z-20 w-72 rounded-md border border-border bg-background p-3 shadow-lg"
            style={{ top: draft.top }}
            quote={draft.quote}
            value={draftBody}
            onChange={setDraftBody}
            onSubmit={() => void submitDraft()}
            onCancel={cancelDraft}
          />
        )}
      </div>
    </div>
  );
}
