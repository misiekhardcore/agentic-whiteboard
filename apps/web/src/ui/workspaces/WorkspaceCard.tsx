import { Badge } from "@konopskidev/ui/components/badge";
import type { WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { FileText, PenTool } from "lucide-react";
import Link from "next/link";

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

const SURFACES: Record<WorkspaceSurface, { Icon: typeof FileText; label: string }> = {
  doc: { Icon: FileText, label: "Document" },
  canvas: { Icon: PenTool, label: "Canvas" },
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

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
  const surfaceLabels = workspace.surfaces.map((surface) => SURFACES[surface].label);

  return (
    <Wrapper className="card flex h-full flex-col gap-3 p-4 transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate font-medium">
            <Link
              href={routes.workspace(workspace.id)}
              draggable={false}
              className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {workspace.name}
            </Link>
          </h2>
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
                {initials(workspace.creator)}
              </span>
              <span className="truncate">{workspace.creator}</span>
            </>
          )}
        </span>

        <span className="flex shrink-0 items-center gap-2">
          <span
            className="flex items-center gap-1.5"
            aria-label={`Surfaces: ${surfaceLabels.join(", ")}`}
          >
            {workspace.surfaces.map((surface) => {
              const { Icon } = SURFACES[surface];
              return <Icon key={surface} aria-hidden className="size-4" />;
            })}
          </span>

          {!!showStage && <Badge variant="secondary">{workspace.statusLabel}</Badge>}
        </span>
      </div>
    </Wrapper>
  );
}
