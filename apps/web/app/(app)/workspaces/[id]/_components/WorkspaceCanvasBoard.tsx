"use client";

import { CanvasBoard } from "./CanvasBoardMount";

import { useCanvasActions } from "@/src/ui/chat/CanvasActions";
import type { ContentAccess } from "@/src/ui/content/access";

export function WorkspaceCanvasBoard({ access }: { access: ContentAccess }) {
  const agentActions = useCanvasActions();

  return <CanvasBoard access={access} agentActions={agentActions} />;
}
