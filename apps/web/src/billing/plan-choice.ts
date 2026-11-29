import { planById, type Plan } from "@v2/capabilities";

import { routes, signUpPath } from "@/src/routes";

/**
 * The one query parameter a chosen plan travels in. The landing page writes it
 * into the sign-up destination; the Billing section reads it from there, so a
 * person who clicked "Team" lands on Team's checkout instead of finding it
 * again.
 */
export const PLAN_PARAM = "plan";

/** A plan id from a URL, or nothing: an unknown value never becomes a choice. */
export function requestedPlan(value: unknown): Plan | undefined {
  return typeof value === "string" ? (planById(value) ?? undefined) : undefined;
}

/**
 * Where a chosen plan resumes: the Billing section, which marks the plan and
 * opens its checkout. Checkout itself is a redirect to the provider, so the
 * hand-off never carries a provider URL.
 */
export function planDestinationPath(plan: Plan): string {
  return `${routes.dashboardBilling}?${PLAN_PARAM}=${plan.id}`;
}

/** The sign-up URL for someone who chose this plan; free needs no parameter. */
export function planSignUpPath(plan: Plan): string {
  return plan.priceMonthlyCents > 0 ? signUpPath(planDestinationPath(plan)) : signUpPath();
}
