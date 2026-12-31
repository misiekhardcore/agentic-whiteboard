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
import { useState, useTransition } from "react";

import { createWorkspaceShareLinkAction, revokeWorkspaceShareLinkAction } from "../actions";

import { ShareStateLine } from "./ShareStateLine";

import type { WorkspaceShareLink } from "@/src/server/workspace-share";

type ShareResult = { ok: true; link: WorkspaceShareLink | null } | { ok: false; error: string };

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
  const [pending, startTransition] = useTransition();

  function run(change: () => Promise<ShareResult>): void {
    setError(null);
    startTransition(async () => {
      const result = await change();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCurrent(result.link);
      setCopied(false);
    });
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
              <Button
                type="button"
                variant="destructive"
                onClick={() => run(() => revokeWorkspaceShareLinkAction(workspaceId))}
                disabled={pending}
              >
                <Trash2 aria-hidden />
                Revoke
              </Button>
            </>
          ) : (
            <Button
              type="button"
              onClick={() =>
                run(() =>
                  createWorkspaceShareLinkAction(workspaceId).then((result) =>
                    result.ok ? { ok: true, link: result.link } : result,
                  ),
                )
              }
              disabled={pending}
            >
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
