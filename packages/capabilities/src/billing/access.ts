import { defaultPlan, planById } from "./plans";
import type { Plan } from "./plans";
import type { BillingAccount, Entitlement } from "./types";

export function planInEffect(entitlement: Entitlement | null, now: Date = new Date()): Plan {
  if (entitlement === null) return defaultPlan();
  if (Date.parse(entitlement.periodEnd) <= now.getTime()) return defaultPlan();

  return planById(entitlement.planId) ?? defaultPlan();
}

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
