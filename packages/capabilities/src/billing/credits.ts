import { plansFor } from "./plans";
import type { Plan, PlanAudience, PlanId } from "./plans";
import type { Entitlement } from "./types";

export const TOKENS_PER_CREDIT = 1_000;

export const RUN_CREDIT_GRANT = 5;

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

export function creditsForTokens(tokens: number): number {
  return Math.ceil(Math.max(0, tokens) / TOKENS_PER_CREDIT);
}

function currentEntitlement(
  plan: Plan,
  entitlement: Entitlement | null,
  now: Date,
): Entitlement | null {
  if (entitlement === null || entitlement.planId !== plan.id) return null;
  if (Date.parse(entitlement.periodEnd) <= now.getTime()) return null;

  return entitlement;
}

export function creditBudget(
  plan: Plan,
  entitlement: Entitlement | null,
  now: Date = new Date(),
): CreditBudget {
  const current = currentEntitlement(plan, entitlement, now);
  const used = current?.credits.used ?? 0;
  const reserved = current?.reserved ?? 0;

  return {
    limit: plan.creditsPerMonth,
    used,
    reserved,
    remaining: Math.max(0, plan.creditsPerMonth - used - reserved),
    grant: RUN_CREDIT_GRANT,
  };
}

export function upgradePath(plan: Plan, audience: PlanAudience): UpgradePath | null {
  const next = plansFor(audience)
    .filter((candidate) => candidate.creditsPerMonth > plan.creditsPerMonth)
    .sort((left, right) => left.priceMonthlyCents - right.priceMonthlyCents)
    .at(0);

  return next === undefined ? null : { planId: next.id, name: next.name };
}

export function runBudget(
  plan: Plan,
  entitlement: Entitlement | null,
  audience: PlanAudience,
  now: Date = new Date(),
): RunBudget {
  const budget = creditBudget(plan, entitlement, now);
  const current = currentEntitlement(plan, entitlement, now);

  return {
    ...budget,
    allowed: budget.remaining >= budget.grant,
    periodEnd: current?.periodEnd ?? null,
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
