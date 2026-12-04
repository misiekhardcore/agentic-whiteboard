import { can } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";

/**
 * The one authorization rule every content write uses: the row is found, and
 * the actor must hold `workspace.write` on it. A write on an archived workspace
 * gets the row back only for its handler to refuse it as read-only, so the two
 * refusals stay distinct.
 */
export async function authorizeWorkspaceWrite(
  context: CapabilityContext,
  workspaceId: string,
): Promise<WorkspaceRecord | null> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) return null;
  return can(context.actor, "workspace.write", workspace) ? workspace : null;
}
