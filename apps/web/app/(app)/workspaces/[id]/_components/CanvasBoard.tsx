"use client";

import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { canvasBindingName, canvasShapeName, isRecord } from "@v2/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tldraw,
  createBindingId,
  createShapeId,
  type Editor,
  type TLAssetStore,
  type TLShape,
} from "tldraw";
import "tldraw/tldraw.css";

import { apiClient, apiOutcome } from "@/src/api/client";
import { useCanvasActions } from "@/src/ui/chat/CanvasActions";

const assets: TLAssetStore = {
  upload(_asset, file) {
    return Promise.resolve({ src: URL.createObjectURL(file) });
  },
  resolve(asset) {
    return asset.props.src ?? null;
  },
};

const HINT_MS = 600;

const assetUrls = getAssetUrls({ baseUrl: "/tldraw" });

export function CanvasBoard({ workspaceId, readOnly }: { workspaceId: string; readOnly: boolean }) {
  const { actions, ack } = useCanvasActions();
  const { resolvedTheme } = useTheme();
  const [editor, setEditor] = useState<Editor | null>(null);
  const container = useRef<HTMLDivElement | null>(null);
  const applied = useRef(new Set<string>());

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

    for (const action of actions) {
      if (applied.current.has(action.id)) continue;
      applied.current.add(action.id);

      if (readOnly || editor.getIsReadonly()) continue;

      try {
        const removedShapes = action.records.remove
          .filter((id) => id.startsWith("shape:"))
          .map((id) => createShapeId(canvasShapeName(id)));
        const removedBindings = action.records.remove
          .filter((id) => id.startsWith("binding:"))
          .map((id) => createBindingId(canvasBindingName(id)));

        editor.run(() => {
          editor.deleteBindings(removedBindings);
          editor.deleteShapes(removedShapes);
          editor.store.put([...action.records.shapes, ...action.records.bindings]);
        });

        const shapeIds = action.records.shapes.flatMap((shape) =>
          typeof shape === "object" &&
          shape !== null &&
          "id" in shape &&
          typeof shape.id === "string"
            ? [createShapeId(canvasShapeName(shape.id))]
            : [],
        );
        if (shapeIds.length > 0) {
          editor.setHintingShapes(shapeIds);
          container.current?.setAttribute("data-agent-action", "applied");
          window.setTimeout(() => {
            editor.setHintingShapes([]);
            container.current?.removeAttribute("data-agent-action");
          }, HINT_MS);
        }

        ack(action.id, action.revision);
      } catch (error) {
        console.error("[canvas] the agent's action could not be applied", error);
      }
    }
  }, [actions, ack, editor, readOnly]);

  async function addCanvasComment() {
    if (editor === null) return;
    const selected = editor.getSelectedShapes();
    let shapeId: string | null = null;
    let anchorX = 0.5;
    let anchorY = 0.5;
    let quote = "Canvas comment";
    if (selected.length > 0) {
      const shape = selected[0] as TLShape & {
        x: number;
        y: number;
        props?: { w?: number; h?: number };
      };
      shapeId = String(shape.id);
      const w = shape.props?.w ?? 100;
      const h = shape.props?.h ?? 100;
      anchorX = 0.5;
      anchorY = 0.5;
      quote = `Shape ${shapeId}`;
      void w;
      void h;
    } else {
      const bounds = editor.getViewportPageBounds();
      anchorX = bounds.x + bounds.w / 2;
      anchorY = bounds.y + bounds.h / 2;
      shapeId = null;
    }
    const body = window.prompt("Comment");
    if (body === null || body.trim().length === 0) return;
    await apiOutcome(
      () =>
        apiClient().api.comments.threads.$post({
          json: {
            workspaceId,
            surface: "canvas",
            shapeId,
            anchorX,
            anchorY,
            anchorQuote: quote,
            body: body.trim(),
          },
        }),
      (b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null),
      "Could not add the comment.",
    );
  }

  return (
    <div ref={container} className="relative h-[70dvh] min-h-[24rem] w-full">
      <button
        type="button"
        className="absolute right-2 top-2 z-10 rounded bg-background/80 px-2 py-1 text-xs shadow"
        onClick={() => void addCanvasComment()}
      >
        Comment
      </button>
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
