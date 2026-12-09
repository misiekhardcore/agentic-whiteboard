import { invoke, listWorkspaces } from "@v2/capabilities";
import type { WorkspaceSummaryRecord } from "@v2/capabilities";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

const MAX_PAGES = 20;

export async function loadWorkspaceIndex(
  session: SessionActor,
  options: { includeArchived?: boolean } = {},
): Promise<WorkspaceSummaryRecord[]> {
  const workspaces: WorkspaceSummaryRecord[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await invoke(listWorkspaces, capabilityContext(session), {
      ...(options.includeArchived === undefined
        ? {}
        : { includeArchived: options.includeArchived }),
      ...(cursor === undefined ? {} : { cursor }),
    });

    if (!result.ok) {
      throw new Error(`[workspace] the index was refused: ${result.error}`);
    }

    workspaces.push(...result.workspaces);

    if (result.nextCursor === null) return workspaces;
    cursor = result.nextCursor;
  }

  return workspaces;
}
