import type { ReadyContext } from "../absent-ports";
import { can } from "../can";
import type { WorkspaceRecord } from "../context";

export async function authorizeWorkspaceWrite(
  context: ReadyContext,
  workspaceId: string,
): Promise<WorkspaceRecord | null> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) return null;
  return can(context.actor, "workspace.write", workspace) ? workspace : null;
}
