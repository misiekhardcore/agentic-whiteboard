"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Textarea } from "@konopskidev/ui/components/textarea";
import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { isRecord } from "@v2/contracts";
import { useCallback, useEffect, useState } from "react";
import {
  Tldraw,
  type Editor,
  type TLAssetStore,
} from "tldraw";
import "tldraw/tldraw.css";

import { canvasDraftFromClick, canvasDraftFromSelection, type CanvasDraftPin } from "./canvas-comment";
import { useCanvasAgentActions } from "./use-canvas-agent-actions";

import { apiClient, apiOutcome } from "@/src/api/client";
import { useCanvasActions } from "@/src/ui/chat/CanvasActions";
import { canvasAnchorOf, normalizeShapeId, resolveCanvasAnchor } from "@/src/ui/comments/anchors";
import type { CanvasShape } from "@/src/ui/comments/anchors";
import { focusCommentThread, onCommentFocus, reportCommentState } from "@/src/ui/comments/events";
import { useComments } from "@/src/ui/comments/useComments";

const assets: TLAssetStore = {
  upload(_asset, file) {
    return Promise.resolve({ src: URL.createObjectURL(file) });
  },
  resolve(asset) {
    return asset.props.src ?? null;
  },
};

const assetUrls = getAssetUrls({ baseUrl: "/tldraw" });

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

export function CanvasBoard({ workspaceId, readOnly }: { workspaceId: string; readOnly: boolean }) {
  const { actions, ack } = useCanvasActions();
  const { resolvedTheme } = useTheme();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [tick, setTick] = useState(0);
  const [commentsMode, setCommentsMode] = useState(false);
  const [draft, setDraft] = useState<CanvasDraftPin | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const { threads, reload } = useComments(workspaceId, "canvas");
  useCanvasAgentActions(editor, container, readOnly, actions, ack);

  const connect = useCallback(async () => {
    const outcome = await apiOutcome(
      () =>
        apiClient().api.workspaces[":workspaceId"].canvas.token.$get(
          { param: { workspaceId: encodeURIComponent(workspaceId) } },
          { init: { cache: "no-store" } },
        ),
      (body) => (isRecord(body) ? { url: body.url, token: body.token } : null),
      "The canvas service did not answer.",
    );
    if (!outcome.ok) throw new Error("The canvas service did not answer.");

    const { url, token } = outcome;
    if (typeof url !== "string" || typeof token !== "string") {
      throw new Error("The canvas token response was incomplete.");
    }

    return `${url.replace(/\/+$/, "")}/connect/${encodeURIComponent(workspaceId)}?token=${encodeURIComponent(token)}`;
  }, [workspaceId]);

  const store = useSync({ uri: connect, assets });

  useEffect(() => {
    if (editor === null) return;
    editor.user.updateUserPreferences({
      colorScheme: resolvedTheme === "dark" ? "dark" : "light",
    });
  }, [editor, resolvedTheme]);

  useEffect(() => {
    if (editor === null) return;
    const update = () => setTick((value) => value + 1);
    const stop = editor.store.listen(update);
    window.addEventListener("resize", update);
    update();
    return () => {
      stop();
      window.removeEventListener("resize", update);
    };
  }, [editor]);

  useEffect(() => {
    if (threads.length === 0) return;
    const shapes = editor === null ? [] : canvasShapes(editor);
    for (const thread of threads) {
      const anchor = canvasAnchorOf(thread);
      if (anchor === null) continue;
      reportCommentState(thread.id, resolveCanvasAnchor(shapes, anchor).state);
    }
  }, [threads, editor, tick]);

  useEffect(
    () =>
      onCommentFocus((threadId) => {
        setActiveThreadId(threadId);
        container?.scrollIntoView({ block: "nearest" });
      }),
    [container],
  );

  function openDraft(click: { clientX: number; clientY: number }) {
    if (editor === null) return;
    setCommentError(null);
    setDraftBody("");
    setDraft(canvasDraftFromClick(editor, container, click));
  }

  function startCommentFromSelection() {
    if (editor === null) return;
    setCommentError(null);
    setDraftBody("");
    setDraft(canvasDraftFromSelection(editor, container));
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
            surface: "canvas",
            shapeId: draft.shapeId,
            anchorX: draft.anchorX,
            anchorY: draft.anchorY,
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

  return (
    <div ref={setContainer} className="relative h-[70dvh] min-h-[24rem] w-full">
      <div className="absolute right-2 top-2 z-[600] flex items-center gap-1">
        <Button
          type="button"
          variant={commentsMode ? "secondary" : "ghost"}
          size="sm"
          className="h-7 bg-background/80 px-2 text-xs shadow"
          aria-pressed={commentsMode}
          data-testid="canvas-comments-mode-toggle"
          onClick={() => {
            setCommentsMode((value) => !value);
            setDraft(null);
            setDraftBody("");
          }}
        >
          Comments
        </Button>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 bg-background/80 px-2 text-xs shadow"
            data-testid="canvas-add-comment"
            onClick={() => startCommentFromSelection()}
          >
            Comment
          </Button>
        )}
      </div>
      {!!commentsMode && (
        <div
          className="canvas-comments-overlay absolute inset-0 z-[350] cursor-crosshair"
          data-testid="canvas-comments-overlay"
          onClick={(event) => openDraft({ clientX: event.clientX, clientY: event.clientY })}
        />
      )}
      {editor !== null &&
        pins.map((pin) => (
          <Button
            key={pin.threadId}
            type="button"
            className={
              activeThreadId === pin.threadId
                ? "canvas-comment-pin absolute z-[550] flex size-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-primary text-xs font-semibold text-primary-foreground shadow ring-2 ring-ring"
                : "canvas-comment-pin absolute z-[550] flex size-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-primary text-xs font-semibold text-primary-foreground shadow"
            }
            style={{ left: pin.left, top: pin.top }}
            aria-label={`Open comment: ${pin.quote}`}
            data-testid="comment-pin"
            data-thread-id={pin.threadId}
            onClick={(event) => {
              event.stopPropagation();
              setActiveThreadId(pin.threadId);
              focusCommentThread(pin.threadId);
            }}
          >
            C
          </Button>
        ))}
      {draft !== null && (
        <div
          className="canvas-comment-composer absolute z-[600] w-72 rounded-md border border-border bg-background p-3 shadow-lg"
          style={{ left: Math.min(draft.left, 400), top: Math.min(draft.top + 8, 320) }}
          data-testid="comment-composer"
        >
          <p className="mb-2 text-xs text-muted-foreground">“{draft.quote}”</p>
          <Textarea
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
      {commentError !== null && (
        <p
          className="absolute bottom-2 left-2 z-[600] rounded bg-background/90 px-2 py-1 text-sm text-destructive shadow"
          role="alert"
        >
          {commentError}
        </p>
      )}
      <Tldraw
        store={store}
        assetUrls={assetUrls}
        onMount={(mounted) => {
          mounted.updateInstanceState({ isReadonly: readOnly });
          setEditor(mounted);
        }}
      />
    </div>
  );
}
