import type { WorkspaceStatus } from "@v2/contracts";
import { WORKSPACE_STATUSES } from "@v2/contracts";

import { WORKSPACE_STATUS_LABELS } from "./statusLabels";

export type StatusColumn<T> = {
  status: WorkspaceStatus;
  label: string;
  workspaces: T[];
};

export function groupWorkspacesByStatus<T extends { status: WorkspaceStatus }>(
  workspaces: readonly T[],
): StatusColumn<T>[] {
  return WORKSPACE_STATUSES.map((status) => ({
    status,
    label: WORKSPACE_STATUS_LABELS[status],
    workspaces: workspaces.filter((workspace) => workspace.status === status),
  }));
}
