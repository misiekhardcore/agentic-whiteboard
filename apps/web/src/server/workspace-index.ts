import { invoke, listWorkspaces } from "@v2/capabilities";
import type { WorkspaceSummaryRecord } from "@v2/capabilities";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

export async function loadWorkspaceIndex(session: SessionActor): Promise<WorkspaceSummaryRecord[]> {
  const result = await invoke(listWorkspaces, capabilityContext(session), {});

  if (!result.ok) {
    throw new Error(`[workspace] the index was refused: ${result.error}`);
  }

  return result.workspaces;
}
