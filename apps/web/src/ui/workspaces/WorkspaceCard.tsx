import { Badge } from "@konopskidev/ui/components/badge";
import type { WorkspaceStatus, WorkspaceSurface } from "@v2/contracts";
import { FileText, PenTool } from "lucide-react";
import Link from "next/link";

import { routes } from "@/src/routes";

export type WorkspaceCardWorkspace = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  statusLabel: string;
  surfaces: WorkspaceSurface[];
  lastActivity: string;
  touchedBy: string | null;
};

const SURFACES: Record<WorkspaceSurface, { Icon: typeof FileText; label: string }> = {
  doc: { Icon: FileText, label: "Document" },
  canvas: { Icon: PenTool, label: "Canvas" },
};

export function WorkspaceCard({ workspace }: { workspace: WorkspaceCardWorkspace }) {
  const surfaceLabels = workspace.surfaces.map((surface) => SURFACES[surface].label);

  return (
    <li className="card transition-colors hover:border-primary/40">
      <Link
        href={routes.workspace(workspace.id)}
        className="flex h-full flex-col gap-3 p-4 focus-visible:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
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
    </li>
  );
}
