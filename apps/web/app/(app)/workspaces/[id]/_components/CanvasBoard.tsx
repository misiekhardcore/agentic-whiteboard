"use client";

import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { isRecord } from "@v2/contracts";
import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tldraw, type Editor, type TLAssetStore } from "tldraw";
import "tldraw/tldraw.css";

import { CanvasToolbar } from "./CanvasToolbar";
import { ConnectionLine } from "./ConnectionLine";
import type { ConnectionStatus } from "./ConnectionLine";
import { useCanvasAgentActions } from "./use-canvas-agent-actions";
import { useCanvasComments } from "./use-canvas-comments";

import { apiOutcome } from "@/src/api/client";
import { useOptionalCanvasActions } from "@/src/ui/chat/CanvasActions";
import { focusCommentThread } from "@/src/ui/comments/comment-store";
import { CommentComposer } from "@/src/ui/comments/CommentComposer";
import { contentReadOnly } from "@/src/ui/content/access";
import { useContentAccess } from "@/src/ui/content/ContentAccessContext";
import { canvasTokenRequest } from "@/src/ui/content/endpoints";
import { downloadCanvas } from "@/src/ui/doc/canvas-download";
import { SurfaceExportMenu } from "@/src/ui/doc/SurfaceExportMenu";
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

function canvasConnectionStatus(store: ReturnType<typeof useSync>): ConnectionStatus {
  if (store.status === "loading") return "connecting";
  if (store.status === "synced-remote" && store.connectionStatus === "online") return "connected";
  return "disconnected";
}

export function CanvasBoard() {
  const access = useContentAccess();
  const agentActions = useOptionalCanvasActions();
  const workspaceId = access.workspaceId;
  const readOnly = contentReadOnly(access);
  const { resolvedTheme } = useTheme();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  const connect = useCallback(async () => {
    const outcome = await apiOutcome(
      canvasTokenRequest(access),
      (body) => (isRecord(body) ? { url: body.url, token: body.token } : null),
      "The canvas service did not answer.",
    );
    if (!outcome.ok) throw new Error("The canvas service did not answer.");

    const { url, token } = outcome;
    if (typeof url !== "string" || typeof token !== "string") {
      throw new Error("The canvas token response was incomplete.");
    }

    return `${url.replace(/\/+$/, "")}/connect/${encodeURIComponent(workspaceId)}?token=${encodeURIComponent(token)}`;
  }, [access, workspaceId]);

  const store = useSync({ uri: connect, assets });
  const connectionStatus = canvasConnectionStatus(store);
  useCanvasAgentActions(editor, container, readOnly, agentActions);
  const comments = useCanvasComments({ workspaceId, editor, container });
  const commentsRef = useRef(comments);
  const commentsMode = comments.commentsMode;

  useEffect(() => {
    commentsRef.current = comments;
  });

  const toolbarComponents = useMemo(
    () => ({
      Toolbar: function CanvasCommentsToolbar() {
        return (
          <CanvasToolbar
            commentsMode={commentsMode}
            readOnly={readOnly}
            onToggleComments={() => commentsRef.current.toggleCommentsMode()}
            onAddComment={() => commentsRef.current.startCommentFromSelection()}
          />
        );
      },
    }),
    [commentsMode, readOnly],
  );

  useEffect(() => {
    if (editor === null) return;
    editor.user.updateUserPreferences({
      colorScheme: resolvedTheme === "dark" ? "dark" : "light",
    });
  }, [editor, resolvedTheme]);

  return (
    <div className="flex flex-col">
      <div className="doc-bar flex items-center justify-end gap-3 border-b border-border bg-muted/40 px-3 py-2">
        <ConnectionLine
          status={connectionStatus}
          readOnly={readOnly}
          shared={access.kind === "share"}
        />
        <SurfaceExportMenu
          surface="canvas"
          download={(signal) =>
            downloadCanvas({
              workspaceId,
              signal,
              renderSvg: async () => {
                if (editor === null) throw new Error("The canvas is not ready yet.");
                const result = await editor.getSvgString([]);
                return result === undefined ? null : result.svg;
              },
            })
          }
        />
      </div>
      <div ref={setContainer} className="relative isolate h-[70dvh] min-h-[24rem] w-full">
        {!!comments.commentsMode && (
          <div
            className="canvas-comments-overlay absolute inset-0 z-[260] cursor-crosshair"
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
          components={toolbarComponents}
          onMount={(mounted) => {
            mounted.updateInstanceState({ isReadonly: readOnly });
            setEditor(mounted);
          }}
        />
      </div>
    </div>
  );
}
