export const PLAN_AUDIENCES = ["person", "organization"] as const;

export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

export const PLAN_IDS = ["free", "pro", "team", "enterprise"] as const;

export type PlanId = (typeof PLAN_IDS)[number];

export type PlanCapabilities = {
  pdfExport: boolean;
};

export type Plan = {
  id: PlanId;
  name: string;
  audiences: readonly PlanAudience[];
  priceMonthlyCents: number;
  currency: "usd";
  creditsPerMonth: number;
  seatsIncluded: number;
  maxWorkspaces: number | null;
  shareLinks: boolean;
  perSeat: boolean;
  features: readonly string[];
  capabilities: PlanCapabilities;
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
    maxWorkspaces: 3,
    shareLinks: false,
    perSeat: false,
    features: [
      "60 agent credits each month for each person",
      "3 workspaces",
      "1 seat",
      "Community support",
    ],
    capabilities: { pdfExport: false },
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
    maxWorkspaces: null,
    shareLinks: true,
    perSeat: false,
    features: [
      "1,500 agent credits each month for each person",
      "Unlimited workspaces",
      "1 seat",
      "Live collaboration",
      "Share links",
      "PDF export",
      "Email support",
    ],
    capabilities: { pdfExport: true },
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
    maxWorkspaces: null,
    shareLinks: true,
    perSeat: true,
    features: [
      "1,500 agent credits per seat each month",
      "Unlimited workspaces",
      "Per-seat billing",
      "Live collaboration",
      "Voice input",
      "Share links",
      "PDF export",
    ],
    capabilities: { pdfExport: true },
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
    maxWorkspaces: null,
    shareLinks: true,
    perSeat: true,
    features: [
      "6,000 agent credits per seat each month",
      "Unlimited workspaces",
      "Per-seat billing",
      "Everything in Team",
      "PDF export",
      "Priority support",
    ],
    capabilities: { pdfExport: true },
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

export function plansFor(audience: PlanAudience): Plan[] {
  return PLANS.filter((plan) => plan.audiences.includes(audience));
}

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
