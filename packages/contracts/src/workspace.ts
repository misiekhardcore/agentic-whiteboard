import { isOneOf } from "./guards";

export const WORKSPACE_STATUSES = ["PLANNING", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;

export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

export function isWorkspaceStatus(value: unknown): value is WorkspaceStatus {
  return isOneOf(value, WORKSPACE_STATUSES);
}

export const WORKSPACE_SURFACES = ["doc", "canvas"] as const;

export type WorkspaceSurface = (typeof WORKSPACE_SURFACES)[number];
