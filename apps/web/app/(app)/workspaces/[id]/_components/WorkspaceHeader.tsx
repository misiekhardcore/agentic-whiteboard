"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Input } from "@konopskidev/ui/components/input";
import { Archive, MoreHorizontal, Pencil, RotateCcw, Share2, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";

import { deleteWorkspaceAction, setArchivedAction, updateWorkspaceAction } from "../actions";

import { ShareWorkspaceDialog } from "./ShareWorkspaceDialog";

import { ConfirmAction } from "@/src/ui/ConfirmAction";
import { IconButton } from "@/src/ui/IconButton";
import { useSyncedState } from "@/src/ui/useSyncedState";

export function WorkspaceHeader({
  workspaceId,
  initialTitle,
  readOnly,
  shareLink,
}: {
  workspaceId: string;
  initialTitle: string;
  readOnly: boolean;
  shareLink: import("@/src/server/workspace-share").WorkspaceShareLink | null;
}) {
  const [title, setTitle] = useSyncedState(initialTitle, undefined);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialTitle);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function beginRename(): void {
    setDraft(title);
    setEditing(true);
  }

  function submitRename(): void {
    const name = draft.trim();
    if (name === "") return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("name", name);
      await updateWorkspaceAction(workspaceId, formData);
      setTitle(name);
      setEditing(false);
    });
  }

  function cancelRename(): void {
    setDraft(title);
    setEditing(false);
  }

  function archive(): void {
    startTransition(async () => {
      await setArchivedAction(workspaceId, !readOnly);
    });
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                submitRename();
              }}
            >
              <Input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                name="name"
                aria-label="Workspace name"
                autoFocus
                className="h-8 min-w-0 flex-1 basis-48"
              />
              <Button type="submit" variant="outline" size="sm" disabled={pending}>
                Rename
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={cancelRename}
                disabled={pending}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <h1 className="font-display text-h1 break-words [overflow-wrap:anywhere]">{title}</h1>
          )}
        </div>

        <div className="shrink-0">
          {!readOnly && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  type="button"
                  variant="outline"
                  size="sm"
                  label="Workspace actions"
                  data-testid="workspace-menu"
                  disabled={pending}
                >
                  <MoreHorizontal aria-hidden />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => beginRename()}>
                  <Pencil aria-hidden />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShareOpen(true)}>
                  <Share2 aria-hidden />
                  Share
                </DropdownMenuItem>
                <DropdownMenuItem data-testid="workspace-archive" onSelect={() => archive()}>
                  {readOnly ? <RotateCcw aria-hidden /> : <Archive aria-hidden />}
                  {readOnly ? "Restore" : "Archive"}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                  <Trash2 aria-hidden />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {!!readOnly && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  type="button"
                  variant="outline"
                  size="sm"
                  label="Workspace actions"
                  data-testid="workspace-menu"
                  disabled={pending}
                >
                  <MoreHorizontal aria-hidden />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem data-testid="workspace-archive" onSelect={() => archive()}>
                  <RotateCcw aria-hidden />
                  Restore
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
                  <Trash2 aria-hidden />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <ShareWorkspaceDialog
        workspaceId={workspaceId}
        workspaceName={title}
        link={shareLink}
        open={shareOpen}
        onOpenChange={setShareOpen}
      />

      <ConfirmAction
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        showTrigger={false}
        title={`Delete “${title}”?`}
        description="This removes the workspace with its document and canvas, and cannot be undone. Archive keeps the work instead."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          await deleteWorkspaceAction(workspaceId);
        }}
      />
    </>
  );
}
