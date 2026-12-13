"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { WorkspaceCard } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export function SortableWorkspaceCard({
  workspace,
  onError,
}: {
  workspace: WorkspaceCardWorkspace;
  onError: (message: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: workspace.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "touch-none opacity-40" : "touch-none"}
      {...attributes}
      {...listeners}
    >
      <WorkspaceCard workspace={workspace} showStage={false} as="div" onError={onError} />
    </li>
  );
}
