export const WORKSPACE_STATUSES = ["PLANNING", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;

export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

export function isWorkspaceStatus(value: unknown): value is WorkspaceStatus {
  return typeof value === "string" && (WORKSPACE_STATUSES as readonly string[]).includes(value);
}

export const WORKSPACE_ARCHIVE_SCOPES = ["exclude", "include", "only"] as const;

export type WorkspaceArchiveScope = (typeof WORKSPACE_ARCHIVE_SCOPES)[number];

export const WORKSPACE_SURFACES = ["doc", "canvas"] as const;

export type WorkspaceSurface = (typeof WORKSPACE_SURFACES)[number];
