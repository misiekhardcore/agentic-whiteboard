import type { WorkspaceSummaryRecord } from "@v2/capabilities";

import { activityLabel } from "./activityLabel";
import { WORKSPACE_STATUS_LABELS } from "./statusLabels";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export function toWorkspaceCard(
  workspace: WorkspaceSummaryRecord,
  now: Date,
): WorkspaceCardWorkspace {
  return {
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    status: workspace.status,
    statusLabel: WORKSPACE_STATUS_LABELS[workspace.status],
    position: workspace.position,
    surfaces: workspace.surfaces,
    lastActivity: activityLabel(workspace.lastActivityAt, now),
    touchedBy: workspace.touchedBy,
    creator: workspace.creator,
    archivedAt: workspace.archivedAt,
  };
}
