"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Copy, Link2, Share2, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";

import { createShareLinkAction, revokeShareLinkAction } from "../actions";

import { ShareStateLine } from "./ShareStateLine";

import type { WorkspaceShareLink } from "@/src/server/workspace-share";

type ShareResult = { ok: true; link: WorkspaceShareLink | null } | { ok: false; error: string };

export function ShareWorkspaceControl({
  workspaceId,
  link,
}: {
  workspaceId: string;
  link: WorkspaceShareLink | null;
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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={pending}>
          <Share2 aria-hidden />
          Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <div className="stack-tight px-2 py-1.5 text-xs text-muted-foreground">
          <ShareStateLine link={current} copied={copied} />
        </div>
        {hasLink ? (
          <>
            <DropdownMenuItem onSelect={() => copy()}>
              <Copy aria-hidden />
              Copy
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => run(() => revokeShareLinkAction(workspaceId))}
            >
              <Trash2 aria-hidden />
              Revoke
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            onSelect={() =>
              run(() =>
                createShareLinkAction(workspaceId).then((result) =>
                  result.ok ? { ok: true, link: result.link } : result,
                ),
              )
            }
          >
            <Link2 aria-hidden />
            Create link
          </DropdownMenuItem>
        )}
        {error === null ? null : (
          <p className="px-2 py-1.5 text-xs text-destructive" role="alert">
            {error}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
