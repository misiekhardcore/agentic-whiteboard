"use client";

import { useSync } from "@tldraw/sync";
import { useCallback } from "react";
import { Tldraw } from "tldraw";
import "tldraw/tldraw.css";
import type { TLAssetStore } from "tldraw";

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

/**
 * The canvas island. tldraw owns the drawing and the sync client; a fresh
 * connection token is asked for on every (re)connect, so a stale token never
 * travels and archiving revokes the live session.
 */
export function CanvasBoard({ workspaceId, readOnly }: { workspaceId: string; readOnly: boolean }) {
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

  return (
    // tldraw fills its parent, so the parent owns the height.
    <div className="relative h-[70dvh] min-h-[24rem] w-full">
      <Tldraw
        store={store}
        onMount={(editor) => {
          editor.updateInstanceState({ isReadonly: readOnly });
        }}
      />
    </div>
  );
}
