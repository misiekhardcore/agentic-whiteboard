/**
 * The one plan catalog. The billing page, the checkout call and the
 * entitlement rules read this module; no surface restates a price, a credit
 * count or a feature list.
 *
 * A price is in cents for the billing period. A per-seat plan states the price
 * of one seat, so a checkout multiplies it by the seat count; every other plan
 * has one price for the account. `providerPriceEnv` names the deployment
 * variable that holds the provider's price id for the same money — the id is a
 * deployment identifier, never a second definition of the amount.
 */

export const PLAN_AUDIENCES = ["person", "organization"] as const;

export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

export const PLAN_IDS = ["free", "pro", "team", "enterprise"] as const;

export type PlanId = (typeof PLAN_IDS)[number];

export type Plan = {
  id: PlanId;
  name: string;
  audiences: readonly PlanAudience[];
  /** Cents per period: the whole plan, or one seat when `perSeat`. */
  priceMonthlyCents: number;
  currency: "usd";
  creditsPerMonth: number;
  /** The fewest seats the plan can be bought with. */
  seatsIncluded: number;
  perSeat: boolean;
  features: readonly string[];
  /** The environment variable naming this plan's provider price id. */
  providerPriceEnv: string | null;
};

export const DEFAULT_PLAN_ID: PlanId = "free";

export const PLANS: readonly Plan[] = [
  {
    id: "free",
    name: "Free",
    audiences: ["person", "organization"],
    priceMonthlyCents: 0,
    currency: "usd",
    creditsPerMonth: 60,
    seatsIncluded: 1,
    perSeat: false,
    features: ["60 agent credits each month", "1 seat", "Community support"],
    providerPriceEnv: null,
  },
  {
    id: "pro",
    name: "Pro",
    audiences: ["person"],
    priceMonthlyCents: 2000,
    currency: "usd",
    creditsPerMonth: 1500,
    seatsIncluded: 1,
    perSeat: false,
    features: ["1,500 agent credits each month", "1 seat", "Live collaboration", "Email support"],
    providerPriceEnv: "STRIPE_PRICE_PRO",
  },
  {
    id: "team",
    name: "Team",
    audiences: ["organization"],
    priceMonthlyCents: 5000,
    currency: "usd",
    creditsPerMonth: 1500,
    seatsIncluded: 1,
    perSeat: true,
    features: [
      "1,500 pooled agent credits each month",
      "Per-seat billing",
      "Live collaboration",
      "Voice input",
      "Share links",
    ],
    providerPriceEnv: "STRIPE_PRICE_TEAM",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    audiences: ["organization"],
    priceMonthlyCents: 10000,
    currency: "usd",
    creditsPerMonth: 6000,
    seatsIncluded: 1,
    perSeat: true,
    features: [
      "6,000 agent credits each month",
      "Per-seat billing",
      "Everything in Team",
      "PDF export",
      "Priority support",
    ],
    providerPriceEnv: "STRIPE_PRICE_ENTERPRISE",
  },
];

export function planById(id: string): Plan | null {
  return PLANS.find((plan) => plan.id === id) ?? null;
}

export function defaultPlan(): Plan {
  const plan = planById(DEFAULT_PLAN_ID);
  if (plan === null) throw new Error("The free plan is missing from the catalog");
  return plan;
}

/** The plans an account of this audience may buy, free first. */
export function plansFor(audience: PlanAudience): Plan[] {
  return PLANS.filter((plan) => plan.audiences.includes(audience));
}

/** What switching to another plan adds or removes, in the units the card states. */
export type PlanDifference = {
  creditsPerMonth: number;
  priceMonthlyCents: number;
};

export function planDifference(current: Plan, next: Plan): PlanDifference {
  return {
    creditsPerMonth: next.creditsPerMonth - current.creditsPerMonth,
    priceMonthlyCents: next.priceMonthlyCents - current.priceMonthlyCents,
  };
}
