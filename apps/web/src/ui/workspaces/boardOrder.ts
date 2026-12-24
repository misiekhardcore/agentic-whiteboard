import type { UniqueIdentifier } from "@dnd-kit/core";
import type { WorkspaceStatus } from "@v2/contracts";
import { WORKSPACE_STATUSES } from "@v2/contracts";

import { groupWorkspacesByStatus } from "./groupWorkspacesByStatus";
import { WORKSPACE_STATUS_LABELS } from "./statusLabels";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export type WorkspaceColumns = Record<WorkspaceStatus, WorkspaceCardWorkspace[]>;

export function columnsOf(workspaces: readonly WorkspaceCardWorkspace[]): WorkspaceColumns {
  const columns = groupWorkspacesByStatus(workspaces);

  const sorted = new Map(
    columns.map((column) => [
      column.status,
      [...column.workspaces].sort(
        (left, right) => left.position - right.position || left.name.localeCompare(right.name),
      ),
    ]),
  );

  return {
    PLANNING: sorted.get("PLANNING") ?? [],
    IN_PROGRESS: sorted.get("IN_PROGRESS") ?? [],
    IN_REVIEW: sorted.get("IN_REVIEW") ?? [],
    DONE: sorted.get("DONE") ?? [],
  };
}

export function isStatus(value: unknown): value is WorkspaceStatus {
  return typeof value === "string" && WORKSPACE_STATUSES.some((status) => status === value);
}

export function columnOf(columns: WorkspaceColumns, id: UniqueIdentifier): WorkspaceStatus | null {
  const needle = String(id);
  if (isStatus(needle)) return needle;

  return (
    WORKSPACE_STATUSES.find((status) =>
      columns[status].some((workspace) => workspace.id === needle),
    ) ?? null
  );
}

export function insertCard(
  columns: WorkspaceColumns,
  card: WorkspaceCardWorkspace,
  to: WorkspaceStatus,
  index: number,
): WorkspaceColumns {
  const target = columns[to];
  const moved: WorkspaceCardWorkspace = {
    ...card,
    status: to,
    statusLabel: WORKSPACE_STATUS_LABELS[to],
  };

  return {
    ...columns,
    [card.status]: columns[card.status].filter((workspace) => workspace.id !== card.id),
    [to]: [...target.slice(0, index), moved, ...target.slice(index)],
  };
}

export function reorderColumn(
  columns: WorkspaceColumns,
  status: WorkspaceStatus,
  activeId: string,
  overId: string,
): WorkspaceColumns {
  const items = columns[status];
  const from = items.findIndex((workspace) => workspace.id === activeId);
  const to = items.findIndex((workspace) => workspace.id === overId);

  if (from === -1 || to === -1 || from === to) return columns;

  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return columns;
  next.splice(to, 0, moved);

  return { ...columns, [status]: next };
}

export type WorkspacePlacement = {
  status: WorkspaceStatus;
  previousId: string | null;
  nextId: string | null;
};

export function placementOf(columns: WorkspaceColumns, id: string): WorkspacePlacement | null {
  if (isStatus(id)) return null;

  const status = columnOf(columns, id);
  if (status === null) return null;

  return { status, ...neighbours(columns[status], id) };
}

export function settleMove(
  columns: WorkspaceColumns,
  started: WorkspaceColumns,
  id: string,
): WorkspacePlacement | null {
  const landing = placementOf(columns, id);
  if (landing === null) return null;

  const before = placementOf(started, id);
  if (before === null) return landing;

  const unmoved =
    before.status === landing.status &&
    before.previousId === landing.previousId &&
    before.nextId === landing.nextId;

  return unmoved ? null : landing;
}

export function neighbours(
  column: readonly WorkspaceCardWorkspace[],
  id: string,
): { previousId: string | null; nextId: string | null } {
  const index = column.findIndex((workspace) => workspace.id === id);

  return {
    previousId: index > 0 ? (column[index - 1]?.id ?? null) : null,
    nextId: index === -1 ? null : (column[index + 1]?.id ?? null),
  };
}
