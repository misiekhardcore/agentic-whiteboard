"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@konopskidev/ui/components/dialog";
import { Copy, Link2, Trash2 } from "lucide-react";
import { useState } from "react";

import { createWorkspaceShareLinkAction, revokeWorkspaceShareLinkAction } from "../actions";

import { ShareStateLine } from "./ShareStateLine";

import type { WorkspaceShareLink } from "@/src/server/workspace-share";
import { useActionRunner } from "@/src/ui/useActionRunner";

export function ShareWorkspaceDialog({
  workspaceId,
  link,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  link: WorkspaceShareLink | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [current, setCurrent] = useState<WorkspaceShareLink | null>(link);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { pending, run } = useActionRunner(setError);

  function applyLink(result: { link: WorkspaceShareLink | null }): void {
    setCurrent(result.link);
    setCopied(false);
  }

  function create(): void {
    setError(null);
    run(() => createWorkspaceShareLinkAction(workspaceId), applyLink);
  }

  function revoke(): void {
    setError(null);
    run(() => revokeWorkspaceShareLinkAction(workspaceId), applyLink);
  }

  function copy(): void {
    if (current === null) return;
    const url = `${window.location.origin}${current.path}`;
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setError("The link could not be copied. Copy it from the address bar instead."),
    );
  }

  const hasLink = current !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share workspace</DialogTitle>
        </DialogHeader>
        <div className="stack-tight">
          <ShareStateLine link={current} copied={copied} />
          {error === null ? null : (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          {hasLink ? (
            <>
              <Button type="button" variant="outline" onClick={() => copy()} disabled={pending}>
                <Copy aria-hidden />
                Copy link
              </Button>
              <Button type="button" variant="destructive" onClick={revoke} disabled={pending}>
                <Trash2 aria-hidden />
                Revoke
              </Button>
            </>
          ) : (
            <Button type="button" onClick={create} disabled={pending}>
              <Link2 aria-hidden />
              Create link
            </Button>
          )}
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Close
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
