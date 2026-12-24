"use client";

import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { canvasBindingName, canvasShapeName } from "@v2/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tldraw,
  createBindingId,
  createShapeId,
  type Editor,
  type TLAssetStore,
  type TLRecord,
} from "tldraw";
import "tldraw/tldraw.css";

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
    const response = await fetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/canvas/token`,
      {
        cache: "no-store",
      },
    );
    if (!response.ok) throw new Error("The canvas service did not answer.");

    const body: unknown = await response.json();
    const url = typeof body === "object" && body !== null && "url" in body ? body.url : undefined;
    const token =
      typeof body === "object" && body !== null && "token" in body ? body.token : undefined;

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
          editor.store.put([...action.records.shapes, ...action.records.bindings] as TLRecord[]);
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

  return (
    <div ref={container} className="relative h-[70dvh] min-h-[24rem] w-full">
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
