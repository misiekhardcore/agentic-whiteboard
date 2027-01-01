"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { CanvasHandover } from "./canvas-handover";

import { apiClient } from "@/src/api/client";

export type CanvasActionsValue = {
  actions: CanvasHandover[];
  publish: (action: CanvasHandover) => void;
  ack: (actionId: string, revision?: number) => void;
};

const CanvasActionsContext = createContext<CanvasActionsValue | null>(null);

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

      void apiClient()
        .api.workspaces[":workspaceId"].canvas.ack.$post({
          param: { workspaceId: encodeURIComponent(workspaceId) },
          json: { actionId, revision },
        })
        .catch(() => undefined);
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

export function useOptionalCanvasActions(): CanvasActionsValue | null {
  return useContext(CanvasActionsContext);
}
