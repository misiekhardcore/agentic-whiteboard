"use client";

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

import { useCanvasActions } from "./CanvasActions";

/**
 * Uploads no files: a pasted image keeps its data URL in the browser. The
 * sync server stores the record either way.
 */
const assets: TLAssetStore = {
  upload(_asset, file) {
    return Promise.resolve({ src: URL.createObjectURL(file) });
  },
  resolve(asset) {
    return asset.props.src ?? null;
  },
};

const HINT_MS = 600;

/**
 * The editor's fonts, icons and translations come from this deployment, not
 * from tldraw's CDN: `scripts/copy-tldraw-assets.mjs` puts them in
 * `public/tldraw`, and this points at that copy. The object is module scope
 * because the component re-resolves its assets whenever the prop changes.
 */
const assetUrls = getAssetUrls({ baseUrl: "/tldraw" });

/**
 * The canvas island. tldraw owns the drawing and the sync client; the board
 * also applies the agent's actions through its own store, so the edit is
 * immediate, reaches every other board through tldraw sync, and is undoable
 * by the person.
 */
export function CanvasBoard({ workspaceId, readOnly }: { workspaceId: string; readOnly: boolean }) {
  const { actions, ack } = useCanvasActions();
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

    for (const action of actions) {
      if (applied.current.has(action.id)) continue;
      applied.current.add(action.id);

      // An archived workspace, or a board that is only reading, drops the
      // action rather than writing it; the room reports it was not applied.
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
          // The container is outside React's tree, so hinting is a DOM fact
          // that clears itself rather than a second render.
          container.current?.setAttribute("data-agent-action", "applied");
          window.setTimeout(() => {
            editor.setHintingShapes([]);
            container.current?.removeAttribute("data-agent-action");
          }, HINT_MS);
        }

        ack(action.id, action.revision);
      } catch (error) {
        // A rejected record must not block the queue; the room will report
        // that the board never confirmed it.
        console.error("[canvas] the agent's action could not be applied", error);
      }
    }
  }, [actions, ack, editor, readOnly]);

  return (
    // tldraw fills its parent, so the parent owns the height.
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
