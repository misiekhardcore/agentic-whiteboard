"use client";

import { Button } from "@konopskidev/ui/components/button";
import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type * as Y from "yjs";

import { BlockIdentity } from "./BlockIdentity";
import { DocToolbar } from "./DocToolbar";

import { apiClient, apiOutcome } from "@/src/api/client";
import { createDocAnchor, documentAnchorOf, resolveDocAnchor } from "@/src/ui/comments/anchors";
import { focusCommentThread, onCommentFocus, reportCommentState } from "@/src/ui/comments/events";
import { useComments } from "@/src/ui/comments/useComments";
import { MediaImage } from "@/src/ui/doc/media-image";
import { useMediaImages } from "@/src/ui/doc/use-media-images";

type DraftComment = {
  blockId: string;
  anchorStart: string;
  anchorEnd: string;
  quote: string;
  top: number;
};

type GutterMarker = {
  threadId: string;
  quote: string;
  top: number;
};

function blockContentPositions(editor: Editor): Map<string, number> {
  const positions = new Map<string, number>();
  editor.state.doc.descendants((node, pos) => {
    const id: unknown = node.attrs?.blockId;
    if (typeof id === "string" && id.length > 0 && !positions.has(id)) {
      positions.set(id, pos + 1);
    }
  });
  return positions;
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
  const [, setTick] = useState(0);
  const [docVersion, setDocVersion] = useState(0);
  const [commentsMode, setCommentsMode] = useState(false);
  const [draft, setDraft] = useState<DraftComment | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [commentsBox, setCommentsBox] = useState<HTMLDivElement | null>(null);
  const { threads, reload } = useComments(workspaceId, "document");
  const media = useMediaImages(workspaceId);

  useEffect(() => {
    const update = () => setDocVersion((version) => version + 1);
    ydoc.on("update", update);
    return () => {
      ydoc.off("update", update);
    };
  }, [ydoc]);

  useEffect(() => {
    const update = () => setTick((value) => value + 1);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
    };
  }, []);

  useEffect(() => {
    if (threads.length === 0) return;
    for (const thread of threads) {
      const anchor = documentAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveDocAnchor(ydoc, anchor).state);
    }
  }, [threads, ydoc, docVersion]);

  function startComment() {
    if (editor === null) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      setCommentError("Select some text first.");
      return;
    }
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
      setCommentError("Comments need a block.");
      return;
    }
    const $to = editor.state.doc.resolve(to);
    if ($to.depth < blockDepth || $to.before(blockDepth) !== blockPos) {
      setCommentError("Selection must stay in one block.");
      return;
    }
    const blockStart = blockPos + 1;
    const fromOffset = from - blockStart;
    const toOffset = to - blockStart;
    if (fromOffset < 0 || toOffset < fromOffset) {
      setCommentError("Selection must stay in one block.");
      return;
    }
    const quote = editor.state.doc.textBetween(from, to, " ");
    if (quote.trim().length === 0) {
      setCommentError("Select some text first.");
      return;
    }
    let anchor: ReturnType<typeof createDocAnchor>;
    try {
      anchor = createDocAnchor(ydoc, { blockId, from: fromOffset, to: toOffset });
    } catch {
      setCommentError("Could not anchor the comment.");
      return;
    }
    setCommentError(null);
    const coords = editor.view.coordsAtPos(from);
    const top =
      commentsBox === null ? 0 : coords.bottom - commentsBox.getBoundingClientRect().top + 8;
    setDraft({
      blockId: anchor.blockId,
      anchorStart: anchor.start,
      anchorEnd: anchor.end,
      quote,
      top,
    });
    setDraftBody("");
  }

  async function submitDraft() {
    if (draft === null) return;
    const body = draftBody.trim();
    if (body.length === 0) return;
    const outcome = await apiOutcome(
      () =>
        apiClient().api.comments.threads.$post({
          json: {
            workspaceId,
            surface: "document",
            blockId: draft.blockId,
            anchorStart: draft.anchorStart,
            anchorEnd: draft.anchorEnd,
            anchorQuote: draft.quote,
            body,
          },
        }),
      (b) => (b && typeof b === "object" ? (b as { thread?: { id?: string } }) : null),
      "Could not add the comment.",
    );
    if (!outcome.ok) {
      setCommentError(outcome.error);
      return;
    }
    setDraft(null);
    setDraftBody("");
    setCommentError(null);
    void reload();
    const threadId = outcome.thread?.id;
    if (typeof threadId === "string") {
      setActiveThreadId(threadId);
      focusCommentThread(threadId);
    }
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

    const update = () => setTick((value) => value + 1);
    editor.on("transaction", update);
    editor.on("selectionUpdate", update);
    update();

    return () => {
      editor.off("transaction", update);
      editor.off("selectionUpdate", update);
    };
  }, [editor]);

  useEffect(() => {
    if (editor === null) return;
    return onCommentFocus((threadId) => {
      setActiveThreadId(threadId);
      const thread = threads.find((candidate) => candidate.id === threadId);
      if (thread === undefined) return;
      const anchor = documentAnchorOf(thread);
      if (anchor === null) return;
      const resolution = resolveDocAnchor(ydoc, anchor);
      if (resolution.state === "outdated") return;
      const start = blockContentPositions(editor).get(anchor.blockId);
      if (start === undefined) return;
      const limit = editor.state.doc.content.size;
      const from = Math.min(start + resolution.from, limit);
      const to = Math.min(start + resolution.to, limit);
      if (to <= from) return;
      editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
    });
  }, [editor, threads, ydoc]);

  const markers: GutterMarker[] = [];
  if (editor !== null) {
    const positions =
      commentsBox === null ? new Map<string, number>() : blockContentPositions(editor);
    const rect = commentsBox?.getBoundingClientRect() ?? null;
    for (const thread of threads) {
      const anchor = documentAnchorOf(thread);
      if (anchor === null) continue;
      const resolution = resolveDocAnchor(ydoc, anchor);
      if (resolution.state !== "live") continue;
      const start = positions.get(anchor.blockId);
      if (start === undefined || rect === null) continue;
      const limit = editor.state.doc.content.size;
      const pos = Math.min(start + resolution.from, limit);
      const coords = editor.view.coordsAtPos(pos);
      markers.push({
        threadId: thread.id,
        quote: thread.anchorQuote,
        top: coords.top - rect.top,
      });
    }
  }

  return (
    <div className="flex flex-col">
      <div className="doc-bar flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <DocToolbar editor={editor} readOnly={readOnly} />
          <Button
            type="button"
            variant={commentsMode ? "secondary" : "ghost"}
            size="sm"
            className="doc-tool"
            aria-pressed={commentsMode}
            data-testid="comments-mode-toggle"
            onClick={() => setCommentsMode((value) => !value)}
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
              onClick={() => startComment()}
            >
              Comment
            </Button>
          )}
        </div>
        <div className="doc-bar-side">{children}</div>
      </div>
      {commentError !== null && (
        <p className="px-3 py-1 text-sm text-destructive" role="alert">
          {commentError}
        </p>
      )}
      <div ref={setCommentsBox} className="doc-editor relative flex-1">
        <EditorContent editor={editor} />
        {markers.map((marker) => (
          <button
            key={marker.threadId}
            type="button"
            className={
              activeThreadId === marker.threadId
                ? "doc-comment-marker absolute left-1 z-10 flex size-5 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground shadow ring-2 ring-ring"
                : "doc-comment-marker absolute left-1 z-10 flex size-5 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground shadow"
            }
            style={{ top: marker.top }}
            aria-label={`Open comment: ${marker.quote}`}
            data-testid="comment-marker"
            data-thread-id={marker.threadId}
            onClick={() => {
              setActiveThreadId(marker.threadId);
              focusCommentThread(marker.threadId);
            }}
          >
            C
          </button>
        ))}
        {draft !== null && (
          <div
            className="doc-comment-composer absolute left-8 z-20 w-72 rounded-md border border-border bg-background p-3 shadow-lg"
            style={{ top: draft.top }}
            data-testid="comment-composer"
          >
            <p className="mb-2 text-xs text-muted-foreground">“{draft.quote}”</p>
            <textarea
              aria-label="Comment"
              className="w-full rounded border border-border px-2 py-1 text-sm"
              rows={3}
              value={draftBody}
              onChange={(event) => setDraftBody(event.target.value)}
            />
            <div className="mt-2 flex gap-2">
              <Button
                type="button"
                size="sm"
                disabled={draftBody.trim().length === 0}
                onClick={() => void submitDraft()}
              >
                Comment
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(null);
                  setDraftBody("");
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
