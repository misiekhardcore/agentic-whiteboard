"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { CHANGE_KEYS } from "@v2/contracts";
import { Archive, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

import {
  deleteWorkspaceCardAction,
  setWorkspaceArchivedAction,
} from "@/app/(app)/workspaces/actions";
import { useOptionalChangesDispatch } from "@/src/ui/changes/ChangesProvider";
import { ConfirmAction } from "@/src/ui/ConfirmAction";

export function WorkspaceCardMenu({
  workspace,
  onError,
}: {
  workspace: WorkspaceCardWorkspace;
  onError?: (message: string) => void;
}) {
  const router = useRouter();
  const announce = useOptionalChangesDispatch();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const archived = (workspace.archivedAt ?? null) !== null;

  function run(change: () => Promise<{ ok: true } | { ok: false; error: string }>): void {
    startTransition(async () => {
      const result = await change();
      if (!result.ok) {
        onError?.(result.error);
        return;
      }
      if (announce !== null) {
        announce([CHANGE_KEYS.workspaces, CHANGE_KEYS.workspace(workspace.id)]);
      } else {
        router.refresh();
      }
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${workspace.name}`}
            disabled={pending}
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {archived ? (
            <DropdownMenuItem
              onSelect={() => run(() => setWorkspaceArchivedAction(workspace.id, false))}
            >
              <RotateCcw aria-hidden />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() => run(() => setWorkspaceArchivedAction(workspace.id, true))}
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
          const result = await deleteWorkspaceCardAction(workspace.id);
          if (!result.ok) {
            onError?.(result.error);
            return;
          }
          if (announce !== null) {
            announce([CHANGE_KEYS.workspaces, CHANGE_KEYS.workspace(workspace.id)]);
          } else {
            router.refresh();
          }
        }}
      />
    </>
  );
}
