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
import { toast } from "@konopskidev/ui/components/sonner";
import { Copy, Link2, Trash2 } from "lucide-react";
import { useState } from "react";

import { createWorkspaceShareLinkAction, revokeWorkspaceShareLinkAction } from "../actions";
import type { ShareFormState } from "../actions";

import { ShareStateLine } from "./ShareStateLine";

import type { WorkspaceShareLink } from "@/src/server/workspace-share";
import { initialFormState } from "@/src/ui/forms/formState";
import { useFormAction } from "@/src/ui/forms/useFormAction";

export function ShareWorkspaceDialog({
  workspaceId,
  workspaceName,
  link,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  workspaceName: string;
  link: WorkspaceShareLink | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [current, setCurrent] = useState<WorkspaceShareLink | null>(link);
  const [copied, setCopied] = useState(false);

  function applyLink(next: WorkspaceShareLink | null): void {
    setCurrent(next);
    setCopied(false);
  }

  async function createShare(
    previous: ShareFormState,
    formData: FormData,
  ): Promise<ShareFormState> {
    const next = await createWorkspaceShareLinkAction(previous, formData);
    if (next.error !== null) {
      toast.error(`Could not create a share link for “${workspaceName}”: ${next.error}`, {
        id: `share-create:${workspaceId}`,
        duration: Infinity,
      });
    }
    return next;
  }

  async function revokeShare(
    previous: ShareFormState,
    formData: FormData,
  ): Promise<ShareFormState> {
    const next = await revokeWorkspaceShareLinkAction(previous, formData);
    if (next.error !== null) {
      toast.error(`Could not revoke the share link for “${workspaceName}”: ${next.error}`, {
        id: `share-revoke:${workspaceId}`,
        duration: Infinity,
      });
    }
    return next;
  }

  const [, createAction, creating] = useFormAction(
    createShare,
    initialFormState({ workspaceId, link }),
    (result) => {
      applyLink(result.values.link);
      toast.success(`Created a share link for “${workspaceName}”.`, {
        id: `share-create:${workspaceId}`,
      });
    },
  );
  const [, revokeAction, revoking] = useFormAction(
    revokeShare,
    initialFormState({ workspaceId, link }),
    (result) => {
      applyLink(result.values.link);
      toast.success(`Revoked the share link for “${workspaceName}”.`, {
        id: `share-revoke:${workspaceId}`,
      });
    },
  );

  function copy(): void {
    if (current === null) return;
    const url = `${window.location.origin}${current.path}`;
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => {
        setCopied(false);
        toast.error(
          `The link for “${workspaceName}” could not be copied. Copy it from the address bar instead.`,
          { id: `share-copy:${workspaceId}`, duration: Infinity },
        );
      },
    );
  }

  const hasLink = current !== null;
  const pending = creating || revoking;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share workspace</DialogTitle>
        </DialogHeader>
        <div className="stack-tight">
          <ShareStateLine link={current} copied={copied} />
        </div>
        <DialogFooter>
          {hasLink ? (
            <>
              <Button type="button" variant="outline" onClick={() => copy()} disabled={pending}>
                <Copy aria-hidden />
                Copy link
              </Button>
              <form action={revokeAction}>
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <Button type="submit" variant="destructive" disabled={pending}>
                  <Trash2 aria-hidden />
                  Revoke
                </Button>
              </form>
            </>
          ) : (
            <form action={createAction}>
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <Button type="submit" disabled={pending}>
                <Link2 aria-hidden />
                Create link
              </Button>
            </form>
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
