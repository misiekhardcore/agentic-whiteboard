"use client";

import { Button } from "@konopskidev/ui/components/button";
import { useTransition } from "react";

import { deleteWorkspaceAction } from "../actions";

export function DeleteWorkspaceForm({ workspaceId, name }: { workspaceId: string; name: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="workspace-delete"
      disabled={pending}
      onClick={() => {
        const confirmed = window.confirm(
          `Delete "${name}" with its document and canvas? This cannot be undone. Archive keeps the work instead.`,
        );
        if (!confirmed) return;

        startTransition(() => {
          void deleteWorkspaceAction(workspaceId);
        });
      }}
    >
      {pending ? "Deleting…" : "Delete workspace"}
    </Button>
  );
}
