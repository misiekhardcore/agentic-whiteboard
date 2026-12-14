import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import type { PortContext } from "../ports";

export async function authorizeWorkspaceWrite(
  context: PortContext<readonly ["workspaces"]>,
  workspaceId: string,
): Promise<WorkspaceRecord | null> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) return null;
  return can(context.actor, "workspace.write", workspace) ? workspace : null;
}
