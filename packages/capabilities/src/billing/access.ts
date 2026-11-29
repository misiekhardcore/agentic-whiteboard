import { defaultPlan, planById } from "./plans";
import type { Plan } from "./plans";
import type { BillingAccount, Entitlement } from "./types";

/**
 * The plan an owner actually has. A paid entitlement stops applying when its
 * period ends, so a cancellation keeps access until the date the provider
 * stated and then falls back to the free plan without anyone writing a row.
 */
export function planInEffect(entitlement: Entitlement | null, now: Date = new Date()): Plan {
  if (entitlement === null) return defaultPlan();
  if (Date.parse(entitlement.periodEnd) <= now.getTime()) return defaultPlan();

  return planById(entitlement.planId) ?? defaultPlan();
}

/** The credits the effective plan grants, with the usage of this period. */
export function creditsInEffect(
  plan: Plan,
  entitlement: Entitlement | null,
): { included: number; used: number } {
  const included = plan.creditsPerMonth;

  if (entitlement === null || entitlement.planId !== plan.id) {
    return { included, used: 0 };
  }

  return { included, used: entitlement.credits.used };
}

/**
 * The seat count the billing page states: what a paid plan was bought with,
 * and otherwise the people the account actually has.
 */
export function seatsInEffect(account: BillingAccount, entitlement: Entitlement | null): number {
  if (
    entitlement !== null &&
    entitlement.seats > 0 &&
    planInEffect(entitlement).priceMonthlyCents > 0
  ) {
    return entitlement.seats;
  }

  return Math.max(1, account.activeMembers);
}
