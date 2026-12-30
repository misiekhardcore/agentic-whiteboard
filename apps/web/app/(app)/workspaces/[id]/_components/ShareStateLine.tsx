"use client";

import type { WorkspaceShareLink } from "@/src/server/workspace-share";

export function ShareStateLine({
  link,
  copied,
}: {
  link: WorkspaceShareLink | null;
  copied: boolean;
}) {
  if (link === null) return <span>Not shared</span>;

  const creator = link.createdBy ?? "a teammate";
  return (
    <span>
      Shared · created by {creator}
      {copied ? " · Copied" : ""}
    </span>
  );
}
