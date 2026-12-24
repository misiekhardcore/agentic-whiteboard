import { isRecord } from "@v2/contracts";

import { plansFor } from "./plans";
import type { Plan, PlanAudience, PlanId } from "./plans";

export const TOKENS_PER_CREDIT = 1_000;

export const RUN_CREDIT_GRANT = 2;

export type CreditUsage = { used: number; reserved: number };

export type CreditBudget = {
  limit: number;
  used: number;
  reserved: number;
  remaining: number;
  grant: number;
};

export type UpgradePath = { planId: PlanId; name: string };

export type RunBudget = CreditBudget & {
  allowed: boolean;
  periodEnd: string | null;
  planId: PlanId;
  upgrade: UpgradePath | null;
};

function isUpgradePath(value: unknown): value is UpgradePath {
  return isRecord(value) && typeof value.planId === "string" && typeof value.name === "string";
}

export function isRunBudget(value: unknown): value is RunBudget {
  if (!isRecord(value)) return false;

  return (
    typeof value.limit === "number" &&
    typeof value.used === "number" &&
    typeof value.reserved === "number" &&
    typeof value.remaining === "number" &&
    typeof value.grant === "number" &&
    typeof value.allowed === "boolean" &&
    (value.periodEnd === null || typeof value.periodEnd === "string") &&
    typeof value.planId === "string" &&
    (value.upgrade === null || isUpgradePath(value.upgrade))
  );
}

export function creditsForTokens(tokens: number): number {
  return Math.ceil(Math.max(0, tokens) / TOKENS_PER_CREDIT);
}

export function creditBudget(plan: Plan, usage: CreditUsage): CreditBudget {
  return {
    limit: plan.creditsPerMonth,
    used: usage.used,
    reserved: usage.reserved,
    remaining: Math.max(0, plan.creditsPerMonth - usage.used - usage.reserved),
    grant: RUN_CREDIT_GRANT,
  };
}

export function upgradePath(plan: Plan, audience: PlanAudience): UpgradePath | null {
  const candidates = plansFor(audience).filter(
    (candidate) => candidate.creditsPerMonth > plan.creditsPerMonth,
  );
  let next: Plan | undefined;
  for (const candidate of candidates) {
    if (next === undefined || candidate.priceMonthlyCents < next.priceMonthlyCents) {
      next = candidate;
    }
  }

  return next === undefined ? null : { planId: next.id, name: next.name };
}

export function runBudget(
  plan: Plan,
  usage: CreditUsage,
  audience: PlanAudience,
  periodEnd: string | null,
): RunBudget {
  const budget = creditBudget(plan, usage);

  return {
    ...budget,
    allowed: budget.remaining >= budget.grant,
    periodEnd,
    planId: plan.id,
    upgrade: upgradePath(plan, audience),
  };
}

export function exhaustionMessage(budget: RunBudget): string {
  const reset =
    budget.periodEnd === null ? "" : ` Your credits reset on ${budget.periodEnd.slice(0, 10)}.`;
  const upgrade =
    budget.upgrade === null ? "" : ` Upgrade to ${budget.upgrade.name} for more credits.`;

  return `You have ${budget.remaining} of ${budget.limit} credits left (${budget.used} used, ${budget.reserved} reserved), and a run reserves ${budget.grant}.${reset}${upgrade}`;
}
