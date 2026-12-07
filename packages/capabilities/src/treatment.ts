import type { GuidanceRecord } from "@v2/contracts";

import { guidanceText } from "./guidance";
import { humanOnlyReasonOf } from "./human-only";

/** The declaration that decides what the agent answers instead of acting. */
type AgentTreatment = {
  guidance?: GuidanceRecord;
  humanOnly?: { reason: string };
};

/**
 * The answer an agent caller gets in place of acting, or `null` when the agent
 * may perform the capability. It is resolved before `authorize`: an
 * account-owned action has no row for the agent to load, and a port stubbed for
 * an agent run must not turn the guidance into "that item could not be found".
 *
 * A guidance record becomes an ordinary answer the agent says back to the
 * person — the reason, the pages, the controls and the route — not a card to
 * render. The words come from the record; the model relays them. No approval is
 * involved: there is nothing to approve when nothing is performed.
 */
export function agentAnswerFor(capability: AgentTreatment): string | null {
  if (capability.guidance !== undefined) {
    return guidanceText(capability.guidance);
  }

  if (capability.humanOnly !== undefined) {
    const reason = humanOnlyReasonOf(capability.humanOnly.reason);

    return reason ?? "The agent cannot perform this operation.";
  }

  return null;
}
