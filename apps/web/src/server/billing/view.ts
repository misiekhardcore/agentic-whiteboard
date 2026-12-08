import { billingRead, invoke } from "@v2/capabilities";
import type { BillingView } from "@v2/capabilities";
import { headers } from "next/headers";

import { capabilityContext } from "../capability-context";
import type { SessionActor } from "../identity/types";

export async function loadBillingView(session: SessionActor): Promise<BillingView | null> {
  const result = await invoke(billingRead, capabilityContext(session, await headers()), {});
  return result.ok ? result.view : null;
}
