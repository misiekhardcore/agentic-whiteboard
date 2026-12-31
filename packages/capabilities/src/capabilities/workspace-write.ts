import type { ReadyContext } from "../absent-ports";
import type { WorkspaceAccess } from "../context";
import { authorizedWorkspace } from "../workspace-access";

export function authorizeWorkspaceWrite(
  context: ReadyContext,
  workspaceId: string,
): Promise<WorkspaceAccess | null> {
  return authorizedWorkspace(context, workspaceId, "workspace_write");
}
