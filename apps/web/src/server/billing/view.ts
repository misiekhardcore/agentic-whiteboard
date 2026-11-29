import { billingRead, invoke } from "@v2/capabilities";
import type { BillingView } from "@v2/capabilities";
import { headers } from "next/headers";

import { capabilityContext } from "../capability-context";
import type { SessionActor } from "../identity/types";

/**
 * The Billing section, and the failed-payment notice the shell reads on every
 * page. Both go through `billing.read`, so the plan the page shows and the plan
 * the rules apply cannot disagree.
 */
export async function loadBillingView(session: SessionActor): Promise<BillingView | null> {
  const result = await invoke(billingRead, capabilityContext(session, await headers()), {});
  return result.ok ? result.view : null;
}
