import { billingCheckout, billingPortal, invoke } from "@v2/capabilities";
import type { PlanId } from "@v2/capabilities";

import { capabilityContext } from "../capability-context";
import type { SessionActor } from "../identity/types";

export type CheckoutResult =
  { ok: true; url: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type PortalResult = { ok: true; url: string } | { ok: false; error: string };

/** Opens the provider's checkout through the capability; grants nothing. */
export async function startCheckout({
  planId,
  seats,
  session,
  headers,
}: {
  planId: PlanId;
  seats?: number;
  session: SessionActor;
  headers: Headers;
}): Promise<CheckoutResult> {
  const result = await invoke(
    billingCheckout,
    capabilityContext(session, headers),
    seats === undefined ? { planId } : { planId, seats },
  );

  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      ...(result.fieldErrors === undefined ? {} : { fieldErrors: result.fieldErrors }),
    };
  }

  return { ok: true, url: result.url };
}

/** Opens the provider's portal, where the card and the cancellation live. */
export async function openPortal({
  session,
  headers,
}: {
  session: SessionActor;
  headers: Headers;
}): Promise<PortalResult> {
  const result = await invoke(billingPortal, capabilityContext(session, headers), {});
  return result.ok ? { ok: true, url: result.url } : { ok: false, error: result.error };
}
