import { invoke, listWorkspaces } from "@v2/capabilities";
import type { WorkspaceSummaryRecord } from "@v2/capabilities";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

/**
 * The index page's only read. It goes through the capability, so the account is
 * the one the session resolved and the ordering is the rule the board will read
 * too. A refusal here is a bug in the account scope rather than a state a person
 * can cause, so it reaches the error boundary instead of an empty page.
 */
export async function loadWorkspaceIndex(session: SessionActor): Promise<WorkspaceSummaryRecord[]> {
  const result = await invoke(listWorkspaces, capabilityContext(session), {});

  if (!result.ok) {
    throw new Error(`[workspace] the index was refused: ${result.error}`);
  }

  return result.workspaces;
}
