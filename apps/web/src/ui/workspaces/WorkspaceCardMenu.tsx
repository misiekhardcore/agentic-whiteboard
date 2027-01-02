"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { toast } from "@konopskidev/ui/components/sonner";
import { CHANGE_KEYS } from "@v2/contracts";
import { Archive, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";

import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

import {
  deleteWorkspaceCardAction,
  setWorkspaceArchivedAction,
} from "@/app/(app)/workspaces/actions";
import { useChangesDispatch } from "@/src/ui/changes/ChangesProvider";
import { ConfirmAction } from "@/src/ui/ConfirmAction";
import { IconButton } from "@/src/ui/IconButton";
import { runAction } from "@/src/ui/runAction";
import { useActionRunner } from "@/src/ui/useActionRunner";

export function WorkspaceCardMenu({ workspace }: { workspace: WorkspaceCardWorkspace }) {
  const announce = useChangesDispatch();
  const { pending, run } = useActionRunner(reportError);
  const [confirming, setConfirming] = useState(false);
  const archived = (workspace.archivedAt ?? null) !== null;

  function reportError(message: string): void {
    toast.error(`Could not change “${workspace.name}”: ${message}`, {
      id: `workspace-card:${workspace.id}`,
      duration: Infinity,
    });
  }

  function announceWorkspace(): void {
    announce([CHANGE_KEYS.workspaces, CHANGE_KEYS.workspace(workspace.id)]);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            type="button"
            variant="ghost"
            size="icon-sm"
            label={`Actions for ${workspace.name}`}
            disabled={pending}
          >
            <MoreHorizontal aria-hidden />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {archived ? (
            <DropdownMenuItem
              onSelect={() =>
                run(() => setWorkspaceArchivedAction(workspace.id, false), announceWorkspace)
              }
            >
              <RotateCcw aria-hidden />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() =>
                run(() => setWorkspaceArchivedAction(workspace.id, true), announceWorkspace)
              }
            >
              <Archive aria-hidden />
              Archive
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmAction
        open={confirming}
        onOpenChange={setConfirming}
        showTrigger={false}
        title={`Delete “${workspace.name}”?`}
        description="This removes the workspace with its document and canvas, and cannot be undone. Archive keeps the work instead."
        confirmLabel="Delete workspace"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          await runAction(
            () => deleteWorkspaceCardAction(workspace.id),
            announceWorkspace,
            reportError,
          );
        }}
      />
    </>
  );
}
