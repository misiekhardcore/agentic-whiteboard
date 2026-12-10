"use client";

import { useTheme } from "@konopskidev/ui/components/theme-provider";
import { getAssetUrls } from "@tldraw/assets/selfHosted";
import { useSync } from "@tldraw/sync";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tldraw,
  type Editor,
  type TLAssetStore,
  type TLBindingId,
  type TLRecord,
  type TLShapeId,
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

    const { url, token } = (await response.json()) as { url: string; token: string };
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
        const removedShapes = action.records.remove.filter((id) => id.startsWith("shape:"));
        const removedBindings = action.records.remove.filter((id) => id.startsWith("binding:"));

        editor.run(() => {
          editor.deleteBindings(removedBindings as TLBindingId[]);
          editor.deleteShapes(removedShapes as TLShapeId[]);
          editor.store.put([...action.records.shapes, ...action.records.bindings] as TLRecord[]);
        });

        const shapeIds = action.records.shapes.map(
          (shape) => (shape as { id: string }).id,
        ) as TLShapeId[];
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
