import { invoke, listActivity } from "@v2/capabilities";
import type { ActivityEntryRecord } from "@v2/capabilities";

import { capabilityContext } from "./capability-context";
import type { SessionActor } from "./identity/types";

const MAX_PAGES = 20;

export async function loadActivityIndex(
  session: SessionActor,
  options: {
    surface?: string | string[];
    actor?: string;
    agentOnly?: boolean;
    outcome?: string;
    limit?: number;
  } = {},
): Promise<ActivityEntryRecord[]> {
  const entries: ActivityEntryRecord[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await invoke(listActivity, capabilityContext(session), {
      ...(options.surface === undefined ? {} : { surface: options.surface }),
      ...(options.actor === undefined ? {} : { actor: options.actor }),
      ...(options.agentOnly === undefined ? {} : { agentOnly: options.agentOnly }),
      ...(options.outcome === undefined ? {} : { outcome: options.outcome }),
      ...(options.limit === undefined ? {} : { limit: options.limit }),
      ...(cursor === undefined ? {} : { cursor }),
    });

    if (!result.ok) {
      throw new Error(`[activity] the index was refused: ${result.error}`);
    }

    entries.push(...result.entries);

    if (result.nextCursor === null) return entries;
    cursor = result.nextCursor;
  }

  return entries;
}
