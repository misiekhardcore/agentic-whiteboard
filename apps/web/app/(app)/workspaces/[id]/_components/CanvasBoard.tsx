"use client";

import { Button } from "@konopskidev/ui/components/button";
import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { isRecord } from "@v2/contracts";
import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Tldraw, type Editor, type TLAssetStore } from "tldraw";
import "tldraw/tldraw.css";

import { useCanvasAgentActions } from "./use-canvas-agent-actions";
import { useCanvasComments } from "./use-canvas-comments";

import { apiClient, apiOutcome } from "@/src/api/client";
import type { CanvasHandover } from "@/src/ui/chat/canvas-handover";
import { useOptionalCanvasActions } from "@/src/ui/chat/CanvasActions";
import { focusCommentThread } from "@/src/ui/comments/comment-store";
import { CommentComposer } from "@/src/ui/comments/CommentComposer";
import { ErrorText } from "@/src/ui/errors/ErrorText";
import { IconButton } from "@/src/ui/IconButton";

const assets: TLAssetStore = {
  upload(_asset, file) {
    return Promise.resolve({ src: URL.createObjectURL(file) });
  },
  resolve(asset) {
    return asset.props.src ?? null;
  },
};

const assetUrls = getAssetUrls({ baseUrl: "/tldraw" });
const EMPTY_ACTIONS: CanvasHandover[] = [];
const NOOP_ACK = () => undefined;

export function CanvasBoard({
  workspaceId,
  readOnly,
  shareToken,
}: {
  workspaceId: string;
  readOnly: boolean;
  shareToken?: string;
}) {
  const canvasActions = useOptionalCanvasActions();
  const actions = canvasActions?.actions ?? EMPTY_ACTIONS;
  const ack = canvasActions?.ack ?? NOOP_ACK;
  const { resolvedTheme } = useTheme();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  const connect = useCallback(async () => {
    const request =
      shareToken === undefined
        ? () =>
            apiClient().api.workspaces[":workspaceId"].canvas.token.$get(
              { param: { workspaceId: encodeURIComponent(workspaceId) } },
              { init: { cache: "no-store" } },
            )
        : () =>
            apiClient().api.share[":token"].canvas.token.$get(
              { param: { token: encodeURIComponent(shareToken) } },
              { init: { cache: "no-store" } },
            );

    const outcome = await apiOutcome(
      request,
      (body) => (isRecord(body) ? { url: body.url, token: body.token } : null),
      "The canvas service did not answer.",
    );
    if (!outcome.ok) throw new Error("The canvas service did not answer.");

    const { url, token } = outcome;
    if (typeof url !== "string" || typeof token !== "string") {
      throw new Error("The canvas token response was incomplete.");
    }

    return `${url.replace(/\/+$/, "")}/connect/${encodeURIComponent(workspaceId)}?token=${encodeURIComponent(token)}`;
  }, [shareToken, workspaceId]);

  const store = useSync({ uri: connect, assets });
  useCanvasAgentActions(editor, container, readOnly, actions, ack);
  const comments = useCanvasComments({ workspaceId, editor, container });

  useEffect(() => {
    if (editor === null) return;
    editor.user.updateUserPreferences({
      colorScheme: resolvedTheme === "dark" ? "dark" : "light",
    });
  }, [editor, resolvedTheme]);

  return (
    <div ref={setContainer} className="relative isolate h-[70dvh] min-h-[24rem] w-full">
      <div className="absolute right-2 top-2 z-[600] flex items-center gap-1">
        <Button
          type="button"
          variant={comments.commentsMode ? "secondary" : "ghost"}
          size="sm"
          className="h-7 bg-background/80 px-2 text-xs shadow"
          aria-pressed={comments.commentsMode}
          data-testid="canvas-comments-mode-toggle"
          onClick={comments.toggleCommentsMode}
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
            onClick={comments.startCommentFromSelection}
          >
            Comment
          </Button>
        )}
      </div>
      {!!comments.commentsMode && (
        <div
          className="canvas-comments-overlay absolute inset-0 z-[350] cursor-crosshair"
          data-testid="canvas-comments-overlay"
          onClick={(event) =>
            comments.openDraft({ clientX: event.clientX, clientY: event.clientY })
          }
        />
      )}
      {editor !== null &&
        comments.pins.map((pin) => (
          <IconButton
            key={pin.threadId}
            type="button"
            className={
              comments.activeThreadId === pin.threadId
                ? "canvas-comment-pin absolute z-[550] flex size-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-primary text-xs font-semibold text-primary-foreground shadow ring-2 ring-ring"
                : "canvas-comment-pin absolute z-[550] flex size-6 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none bg-primary text-xs font-semibold text-primary-foreground shadow"
            }
            style={{ left: pin.left, top: pin.top }}
            label={`Open comment: ${pin.quote}`}
            data-testid="comment-pin"
            data-thread-id={pin.threadId}
            onClick={(event) => {
              event.stopPropagation();
              comments.setActiveThreadId(pin.threadId);
              focusCommentThread(pin.threadId);
            }}
          >
            <MessageCircle className="size-3.5" />
          </IconButton>
        ))}
      {comments.draft !== null && (
        <CommentComposer
          className="canvas-comment-composer absolute z-[600] w-72 rounded-md border border-border bg-background p-3 shadow-lg"
          style={{
            left: Math.min(comments.draft.left, 400),
            top: Math.min(comments.draft.top + 8, 320),
          }}
          quote={comments.draft.quote}
          value={comments.draftBody}
          onChange={comments.setDraftBody}
          onSubmit={() => void comments.submitDraft()}
          onCancel={comments.cancelDraft}
        />
      )}
      {comments.commentError !== null && (
        <div className="absolute bottom-2 left-2 z-[600] rounded bg-background/90 px-2 py-1 shadow">
          <ErrorText>{comments.commentError}</ErrorText>
        </div>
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
