/**
 * Where a workspace's work stands. The value is stored on the workspace row and
 * called a stage in the interface; archiving is not a status, so an archived
 * workspace keeps the stage it had.
 */
export const WORKSPACE_STATUSES = ["PLANNING", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;

export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

export function isWorkspaceStatus(value: unknown): value is WorkspaceStatus {
  return typeof value === "string" && (WORKSPACE_STATUSES as readonly string[]).includes(value);
}

/**
 * The content containers a workspace can have. The v2 workspace always has a
 * document; the canvas joins this list with its own slice, so an index card
 * names the surfaces from one vocabulary rather than hard-coding an icon.
 */
export const WORKSPACE_SURFACES = ["doc", "canvas"] as const;

export type WorkspaceSurface = (typeof WORKSPACE_SURFACES)[number];
