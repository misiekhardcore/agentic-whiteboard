import { creditBudget } from "./credits";
import type { CreditBudget } from "./credits";
import { defaultPlan, planById } from "./plans";
import type { Plan } from "./plans";
import type { BillingAccount, Entitlement } from "./types";

export function planInEffect(entitlement: Entitlement | null, now: Date = new Date()): Plan {
  if (entitlement === null) return defaultPlan();
  if (Date.parse(entitlement.periodEnd) <= now.getTime()) return defaultPlan();

  return planById(entitlement.planId) ?? defaultPlan();
}

export function creditsInEffect(plan: Plan, entitlement: Entitlement | null): CreditBudget {
  return creditBudget(plan, entitlement);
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
