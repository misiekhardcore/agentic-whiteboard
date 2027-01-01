"use client";

import { deleteWorkspaceAction } from "../actions";

import { ConfirmAction } from "@/src/ui/ConfirmAction";

export function DeleteWorkspaceForm({ workspaceId, name }: { workspaceId: string; name: string }) {
  return (
    <ConfirmAction
      title={`Delete “${name}”?`}
      description="This removes the workspace with its document and canvas, and cannot be undone. Archive keeps the work instead."
      confirmLabel="Delete workspace"
      pendingLabel="Deleting…"
      onConfirm={() => deleteWorkspaceAction(workspaceId)}
      triggerLabel="Delete workspace"
      triggerVariant="outline"
    />
  );
}
