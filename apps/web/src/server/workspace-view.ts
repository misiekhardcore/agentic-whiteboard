import { invoke, readWorkspace } from "@v2/capabilities";
import type { RefusalCode, WorkspacePermission } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

export type WorkspaceView =
  | {
      state: "ready";
      title: string;
      revision: string | null;
      readOnly: boolean;
      permission: WorkspacePermission;
      archived: boolean;
    }
  | { state: "refused"; code: RefusalCode; message: string };

export async function loadWorkspaceView(
  workspaceId: string,
  session: SessionActor,
  headers?: Headers,
): Promise<WorkspaceView> {
  const result = await invoke(readWorkspace, capabilityContext(session, headers), { workspaceId });

  if (!result.ok) {
    return { state: "refused", code: result.code, message: result.error };
  }

  return {
    state: "ready",
    title: result.title,
    revision: result.revision,
    readOnly: result.readOnly,
    permission: result.permission,
    archived: result.archived,
  };
}
