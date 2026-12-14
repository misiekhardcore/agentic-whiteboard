import { Badge } from "@konopskidev/ui/components/badge";
import type { WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import Link from "next/link";

import { initialsOf } from "../initials";

import { dayLabel } from "./activityLabel";
import { WorkspaceCardMenu } from "./WorkspaceCardMenu";

import { routes } from "@/src/routes";

export type WorkspaceCardWorkspace = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  statusLabel: string;
  position: number;
  surfaces: WorkspaceSurface[];
  lastActivity: string;
  touchedBy: string | null;
  creator: string | null;
  archivedAt?: string | null;
};

export function WorkspaceCard({
  workspace,
  showStage = true,
  as: Wrapper = "li",
  onError,
}: {
  workspace: WorkspaceCardWorkspace;
  showStage?: boolean;
  as?: "li" | "div";
  onError?: (message: string) => void;
}) {
  const archived = (workspace.archivedAt ?? null) !== null;
  const timestamp = archived
    ? `Archived ${dayLabel(workspace.archivedAt ?? "")}`
    : `Last activity ${workspace.lastActivity}${workspace.touchedBy === null ? "" : ` · ${workspace.touchedBy}`}`;

  return (
    <Wrapper className="card flex h-full flex-col gap-3 p-4 transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href={routes.workspace(workspace.id)}
            draggable={false}
            className="text-inherit no-underline"
          >
            <h2 className="truncate font-medium">{workspace.name}</h2>
          </Link>
          <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
            {workspace.description ?? "No description yet."}
          </p>
        </div>

        <WorkspaceCardMenu workspace={workspace} onError={onError} />
      </div>

      <p className="text-xs text-muted-foreground">{timestamp}</p>

      <div className="mt-auto flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          {workspace.creator !== null && (
            <>
              <span
                aria-hidden
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium uppercase"
              >
                {initialsOf(workspace.creator)}
              </span>
              <span className="truncate">{workspace.creator}</span>
            </>
          )}
        </span>

        {!!showStage && <Badge variant="secondary">{workspace.statusLabel}</Badge>}
      </div>
    </Wrapper>
  );
}
