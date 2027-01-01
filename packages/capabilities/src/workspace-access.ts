import type { Actor } from "@v2/contracts";

import type { ReadyContext } from "./absent-ports";
import { can } from "./can";
import type { ContentAction, WorkspaceAction, WorkspaceResource } from "./can";
import type { WorkspaceAccess, WorkspaceRecord } from "./context";

export function workspaceAccessFor(
  actor: Actor,
  workspace: WorkspaceRecord,
): WorkspaceAccess | null {
  if (actor.organizationId !== workspace.organizationId) return null;

  return { ...workspace, permission: "edit" };
}

export function sharedWorkspaceAccess(workspace: WorkspaceRecord): WorkspaceAccess {
  return { ...workspace, permission: "view" };
}

export function organizationWorkspaceResource(actor: Actor): WorkspaceResource {
  return { organizationId: actor.organizationId, archived: false, permission: "edit" };
}

export async function authorizedWorkspace(
  context: ReadyContext,
  workspaceId: string,
  action: WorkspaceAction | ContentAction,
): Promise<WorkspaceAccess | null> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) return null;

  const access = workspaceAccessFor(context.actor, workspace);
  if (access === null) return null;

  return can(context.actor, action, access) ? access : null;
}
