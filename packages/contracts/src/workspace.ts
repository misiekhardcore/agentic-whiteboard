import { isOneOf } from "./guards";

export const WORKSPACE_STATUSES = ["PLANNING", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;

export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

export function isWorkspaceStatus(value: unknown): value is WorkspaceStatus {
  return isOneOf(value, WORKSPACE_STATUSES);
}

export const WORKSPACE_SURFACES = ["doc", "canvas"] as const;

export type WorkspaceSurface = (typeof WORKSPACE_SURFACES)[number];

export const WORKSPACE_PERMISSIONS = ["view", "share", "edit"] as const;

export type WorkspacePermission = (typeof WORKSPACE_PERMISSIONS)[number];

const PERMISSION_RANK: Record<WorkspacePermission, number> = {
  view: 0,
  share: 1,
  edit: 2,
};

export function isWorkspacePermission(value: unknown): value is WorkspacePermission {
  return isOneOf(value, WORKSPACE_PERMISSIONS);
}

export function workspacePermissionSatisfies(
  held: WorkspacePermission,
  required: WorkspacePermission,
): boolean {
  return PERMISSION_RANK[held] >= PERMISSION_RANK[required];
}

export function roomPermissionFor(permission: WorkspacePermission): "read" | "write" {
  return permission === "edit" ? "write" : "read";
}

export function workspaceReadOnly(resource: {
  permission: WorkspacePermission;
  archived: boolean;
}): boolean {
  return resource.archived || resource.permission !== "edit";
}
