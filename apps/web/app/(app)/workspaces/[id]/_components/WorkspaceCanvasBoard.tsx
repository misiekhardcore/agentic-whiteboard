"use client";

import { CanvasBoard } from "./CanvasBoardMount";

import { useCanvasActions } from "@/src/ui/chat/CanvasActions";

export function WorkspaceCanvasBoard() {
  const agentActions = useCanvasActions();

  return <CanvasBoard agentActions={agentActions} />;
}
