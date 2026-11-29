/**
 * The plan catalog: one module holds the prices, the included credits, the
 * limits and the capabilities every plan grants. The landing page's plan cards,
 * the billing page and the entitlement rules read this module instead of
 * keeping a copy of a number.
 *
 * The amounts are v1's agreed price sheet, with its monthly allowance carried
 * over as credits (the v2 unit). Changing a price or an allowance is one edit
 * here.
 */

export type PlanId = "free" | "pro" | "team" | "enterprise";

/** A plan belongs to the person buying it or to the organization paying. */
export type BillingAudience = "personal" | "team";

/** Mirrors the `BillingOwnerType` database enum. */
export type BillingOwnerType = "PERSON" | "ORGANIZATION";

export type PlanLimits = {
  /** `null` means unlimited. */
  creditsPerMonth: number | null;
  /** `null` means unlimited. */
  workspaces: number | null;
};

export type PlanCapabilities = {
  liveCollaboration: boolean;
  voiceInput: boolean;
  shareLinks: boolean;
  pdfExport: boolean;
};

export type Plan = {
  id: PlanId;
  name: string;
  summary: string;
  /** Monthly price in whole units of billing currency, billed monthly. */
  priceUsd: number;
  /** Billed per member: the subscription quantity is the seat count. */
  perSeat: boolean;
  audience: readonly BillingAudience[];
  /** Qualitative benefits; every number on a card comes from `limits`. */
  features: readonly string[];
  limits: PlanLimits;
  capabilities: PlanCapabilities;
};

export const plans = {
  free: {
    id: "free",
    name: "Free",
    summary: "Everything you need to start mapping.",
    priceUsd: 0,
    perSeat: false,
    audience: ["personal", "team"],
    features: ["Live collaboration on docs and canvas", "Voice input"],
    limits: { creditsPerMonth: 20, workspaces: 3 },
    capabilities: {
      liveCollaboration: true,
      voiceInput: true,
      shareLinks: false,
      pdfExport: false,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    summary: "For solo builders who ship what they map.",
    priceUsd: 12,
    perSeat: false,
    audience: ["personal"],
    features: [
      "Live collaboration on docs and canvas",
      "Voice input",
      "Public share links",
      "PDF export",
    ],
    limits: { creditsPerMonth: 500, workspaces: null },
    capabilities: {
      liveCollaboration: true,
      voiceInput: true,
      shareLinks: true,
      pdfExport: true,
    },
  },
  team: {
    id: "team",
    name: "Team",
    summary: "For teams who think on the same canvas.",
    priceUsd: 12,
    perSeat: true,
    audience: ["team"],
    features: [
      "Unlimited seats",
      "Live collaboration on docs and canvas",
      "Public share links",
      "PDF export",
    ],
    limits: { creditsPerMonth: 500, workspaces: null },
    capabilities: {
      liveCollaboration: true,
      voiceInput: true,
      shareLinks: true,
      pdfExport: true,
    },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    summary: "For orgs running many workspaces at once.",
    priceUsd: 20,
    perSeat: true,
    audience: ["team"],
    features: [
      "Unlimited seats",
      "Live collaboration on docs and canvas",
      "Public share links",
      "PDF export",
    ],
    limits: { creditsPerMonth: 2000, workspaces: null },
    capabilities: {
      liveCollaboration: true,
      voiceInput: true,
      shareLinks: true,
      pdfExport: true,
    },
  },
} as const satisfies Record<PlanId, Plan>;

/** The currency every catalog price is quoted in. */
export const BILLING_CURRENCY = "usd" as const;

export type BillingCurrency = typeof BILLING_CURRENCY;

/** Short names for a limit, used by usage meters. */
export const limitLabels = {
  creditsPerMonth: "Credits",
  workspaces: "Workspaces",
} as const satisfies Record<keyof PlanLimits, string>;

const PLAN_IDS = Object.keys(plans) as PlanId[];

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && PLAN_IDS.includes(value as PlanId);
}

export function getPlan(value: unknown): Plan | undefined {
  return isPlanId(value) ? plans[value] : undefined;
}

export function isPaidPlan(plan: Plan): boolean {
  return plan.priceUsd > 0;
}

/** Whether this plan can be sold to this kind of account. */
export function planServesAudience(plan: Plan, audience: BillingAudience): boolean {
  return plan.audience.includes(audience);
}

/** Every plan offered to this kind of account, in catalog order. */
export function plansForAudience(audience: BillingAudience): Plan[] {
  return Object.values(plans).filter((plan) => planServesAudience(plan, audience));
}

const NUMBER = new Intl.NumberFormat("en-US");

export function formatPlanPrice(plan: Plan): string {
  return `$${NUMBER.format(plan.priceUsd)}`;
}

export function formatPlanPeriod(plan: Plan): string {
  if (!isPaidPlan(plan)) return "forever";
  return plan.perSeat ? "/ month per member" : "/ month";
}

/** The included credits, with the period and the seat rule the price uses. */
export function planCredits(plan: Plan): string {
  if (plan.limits.creditsPerMonth === null) return "Unlimited credits";
  const amount = `${NUMBER.format(plan.limits.creditsPerMonth)} credits`;
  return plan.perSeat ? `${amount} per member / month` : `${amount} per month`;
}

export function planWorkspaces(plan: Plan): string {
  if (plan.limits.workspaces === null) return "Unlimited workspaces";
  return `Up to ${NUMBER.format(plan.limits.workspaces)} workspaces`;
}
