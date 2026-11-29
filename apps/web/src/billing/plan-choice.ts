import { getPlan, isPaidPlan, type Plan } from "@v2/contracts";

import { routes, signUpPath } from "@/src/routes";

/**
 * The one query parameter a chosen plan travels in. The landing page writes it
 * into the sign-up destination; the billing page reads it from there, so a
 * person who clicked "Team" does not have to find Team again.
 */
export const PLAN_PARAM = "plan";

/** A plan id from a URL, or nothing: an unknown value never becomes a choice. */
export function requestedPlan(value: unknown): Plan | undefined {
  return getPlan(value);
}

/**
 * Where a paid plan resumes after sign-up. Checkout is billing's surface
 * (#96); until it exists the index carries the choice in the same `?plan=`
 * parameter, so the hand-off is a contract rather than a dead link.
 */
export function planDestinationPath(plan: Plan): string {
  return `${routes.workspaces}?${PLAN_PARAM}=${plan.id}`;
}

/** The sign-up URL for someone who chose this plan; free needs no parameter. */
export function planSignUpPath(plan: Plan): string {
  return isPaidPlan(plan) ? signUpPath(planDestinationPath(plan)) : signUpPath();
}
