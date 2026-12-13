import { Badge } from "@konopskidev/ui/components/badge";
import type { WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { FileText, PenTool } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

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
  archivedAt?: string | null;
};

const SURFACES: Record<WorkspaceSurface, { Icon: typeof FileText; label: string }> = {
  doc: { Icon: FileText, label: "Document" },
  canvas: { Icon: PenTool, label: "Canvas" },
};

function WorkspaceCardBody({
  workspace,
  menu,
}: {
  workspace: WorkspaceCardWorkspace;
  menu?: ReactNode;
}) {
  const surfaceLabels = workspace.surfaces.map((surface) => SURFACES[surface].label);

  return (
    <>
      {menu !== undefined && <div className="absolute top-3 right-3 z-10">{menu}</div>}

      <Link
        href={routes.workspace(workspace.id)}
        draggable={false}
        className="flex h-full flex-col gap-3 p-4 focus-visible:outline-none"
      >
        <div className="flex items-start justify-between gap-3 pr-8">
          <h2 className="truncate font-medium">{workspace.name}</h2>
          <Badge variant="secondary">{workspace.statusLabel}</Badge>
        </div>

        <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
          {workspace.description ?? "No description yet."}
        </p>

        <div className="mt-auto flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span
            className="flex items-center gap-1.5"
            aria-label={`Surfaces: ${surfaceLabels.join(", ")}`}
          >
            {workspace.surfaces.map((surface) => {
              const { Icon } = SURFACES[surface];
              return <Icon key={surface} aria-hidden className="size-4" />;
            })}
          </span>

          <span className="truncate text-end">
            Last activity {workspace.lastActivity}
            {workspace.touchedBy ? ` · ${workspace.touchedBy}` : ""}
          </span>
        </div>
      </Link>
    </>
  );
}

export function WorkspaceCard({
  workspace,
  menu,
}: {
  workspace: WorkspaceCardWorkspace;
  menu?: ReactNode;
}) {
  return (
    <li className="card relative transition-colors hover:border-primary/40">
      <WorkspaceCardBody workspace={workspace} menu={menu} />
    </li>
  );
}

export function WorkspaceCardSurface({
  workspace,
  menu,
}: {
  workspace: WorkspaceCardWorkspace;
  menu?: ReactNode;
}) {
  return (
    <div className="card relative h-full transition-colors hover:border-primary/40">
      <WorkspaceCardBody workspace={workspace} menu={menu} />
    </div>
  );
}
