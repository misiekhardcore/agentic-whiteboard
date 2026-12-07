import { GUIDANCE_FAMILIES } from "@v2/contracts";
import type { GuidanceFamily, GuidanceRecord } from "@v2/contracts";

import { capabilities } from "./registry";

/**
 * The closed list of families whose actions the agent may not take, and the one
 * reason each is excluded rather than gated. The reason says why an approval
 * cannot supply the authority: an approval is a person answering for a change
 * inside a workspace, and none of these actions is that.
 *
 * The list is closed because who owns the action decides it, not risk. Profile
 * and credentials have no capability yet (identity keeps them as server
 * actions); their records are written with the capability that introduces one.
 */
export const GUIDANCE_FAMILY_REASONS: Record<GuidanceFamily, string> = {
  billing:
    "The agent acts for one person. It cannot take custody of a payment method or sign a contract on the account's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.",
  organization:
    "These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.",
  profile:
    "The person's identity and their own view of the product are theirs. A change here is not content anyone can review or revert, it follows the person into every account, and \u201cmake my name Dana\u201d is not a workspace operation to approve.",
  credentials:
    "The agent does not hold the account's credentials and must not become able to sign in as the person or end every session they have. There is no content a re-read can verify and nothing an approval could hand back.",
};

export { GUIDANCE_FAMILIES };

export type GuidanceCapabilityRecord = { name: string; record: GuidanceRecord };

/** Every guidance record in registry order; the capabilities declare them. */
export function guidanceRecords(): GuidanceCapabilityRecord[] {
  return capabilities.flatMap((capability) =>
    capability.guidance === undefined
      ? []
      : [{ name: capability.name, record: capability.guidance }],
  );
}

/** The answer an agent caller receives in place of performing the action. */
export function guidanceReason(record: GuidanceRecord): string {
  return GUIDANCE_FAMILY_REASONS[record.family];
}
