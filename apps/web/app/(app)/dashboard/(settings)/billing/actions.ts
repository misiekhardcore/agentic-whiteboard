"use server";

import { PLAN_IDS } from "@v2/capabilities";
import type { PlanId } from "@v2/capabilities";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { openPortal, startCheckout } from "@/src/server/billing/mutations";
import { requireActor } from "@/src/server/identity/actor";

/** The state a form starts in; the client owns the value, because a `"use server"` file may export only async functions. */
export type BillingFormState = { error: string | null };

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Checkout and portal are redirects to the provider, not writes. Returning from
 * either grants nothing: the webhook is the only writer of an entitlement.
 */
export async function checkoutAction(
  _previous: BillingFormState,
  formData: FormData,
): Promise<BillingFormState> {
  const planId = field(formData, "planId");

  if (!(PLAN_IDS as readonly string[]).includes(planId)) {
    return { error: "Choose a plan." };
  }

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardBilling));

  const result = await startCheckout({
    planId: planId as PlanId,
    session,
    headers: await headers(),
  });

  if (!result.ok) return { error: result.error };

  redirect(result.url);
}

export async function portalAction(
  _previous: BillingFormState,
  _formData: FormData,
): Promise<BillingFormState> {
  void _previous;
  void _formData;

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardBilling));

  const result = await openPortal({ session, headers: await headers() });
  if (!result.ok) return { error: result.error };

  redirect(result.url);
}
