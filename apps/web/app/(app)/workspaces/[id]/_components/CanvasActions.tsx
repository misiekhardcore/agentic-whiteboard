"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { CanvasHandover } from "./canvas-handover";

type CanvasActionsValue = {
  /** Actions published by the panel, in the order they arrived. */
  actions: CanvasHandover[];
  publish: (action: CanvasHandover) => void;
  ack: (actionId: string, revision?: number) => void;
};

const CanvasActionsContext = createContext<CanvasActionsValue | null>(null);

/**
 * The seam between the agent panel and the board. The panel publishes an
 * action; the board applies it through its own tldraw store and acks it. The
 * provider holds no editor, so the panel never reaches into the canvas.
 */
export function CanvasActions({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const [actions, setActions] = useState<CanvasHandover[]>([]);

  const publish = useCallback((action: CanvasHandover) => {
    setActions((current) =>
      current.some((candidate) => candidate.id === action.id) ? current : [...current, action],
    );
  }, []);

  const ack = useCallback(
    (actionId: string, revision?: number) => {
      if (revision === undefined) return;

      void fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/canvas/ack`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ actionId, revision }),
      }).catch(() => undefined);
    },
    [workspaceId],
  );

  const value = useMemo(() => ({ actions, publish, ack }), [actions, publish, ack]);

  return <CanvasActionsContext.Provider value={value}>{children}</CanvasActionsContext.Provider>;
}

export function useCanvasActions(): CanvasActionsValue {
  const value = useContext(CanvasActionsContext);
  if (value === null) {
    throw new Error("The canvas actions provider is missing.");
  }
  return value;
}
