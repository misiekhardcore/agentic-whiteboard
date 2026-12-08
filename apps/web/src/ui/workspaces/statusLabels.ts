import type { WorkspaceStatus } from "@v2/contracts";

export const WORKSPACE_STATUS_LABELS: Record<WorkspaceStatus, string> = {
  PLANNING: "Planning",
  IN_PROGRESS: "In progress",
  IN_REVIEW: "In review",
  DONE: "Done",
};
