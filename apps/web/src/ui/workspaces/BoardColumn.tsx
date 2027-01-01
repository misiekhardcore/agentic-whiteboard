"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Badge } from "@konopskidev/ui/components/badge";
import type { WorkspaceStatus } from "@v2/contracts";

import { SortableWorkspaceCard } from "./SortableWorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export function BoardColumn({
  status,
  label,
  workspaces,
  onError,
}: {
  status: WorkspaceStatus;
  label: string;
  workspaces: WorkspaceCardWorkspace[];
  onError: (message: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={`flex min-w-0 flex-col gap-3 rounded-lg p-1 transition-colors ${
        isOver ? "bg-accent/40" : ""
      }`}
    >
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {label}
        <Badge variant="secondary">{workspaces.length}</Badge>
      </h2>

      <SortableContext
        items={workspaces.map((workspace) => workspace.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="flex min-h-24 flex-col gap-3">
          {workspaces.map((workspace) => (
            <SortableWorkspaceCard key={workspace.id} workspace={workspace} onError={onError} />
          ))}
          {workspaces.length === 0 && (
            <li className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
              No workspaces in {label.toLowerCase()} yet.
            </li>
          )}
        </ul>
      </SortableContext>
    </section>
  );
}
