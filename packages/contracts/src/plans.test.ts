import { describe, expect, it } from "vitest";

import {
  BILLING_CURRENCY,
  formatPlanPeriod,
  formatPlanPrice,
  getPlan,
  isPaidPlan,
  planCredits,
  plans,
  plansForAudience,
  planWorkspaces,
} from "./plans";

describe("the plan catalog", () => {
  it("keys every plan by its own id", () => {
    for (const [id, plan] of Object.entries(plans)) {
      expect(plan.id).toBe(id);
    }
  });

  it("offers Pro to a person and Team and Enterprise to a team", () => {
    expect(plansForAudience("personal").map((plan) => plan.id)).toEqual(["free", "pro"]);
    expect(plansForAudience("team").map((plan) => plan.id)).toEqual(["free", "team", "enterprise"]);
  });

  it("answers a plan only for an exact catalog id", () => {
    expect(getPlan("pro")?.name).toBe("Pro");
    expect(getPlan("PRO")).toBeUndefined();
    expect(getPlan("gold")).toBeUndefined();
    expect(getPlan(null)).toBeUndefined();
  });

  it("charges for every plan except free", () => {
    expect(isPaidPlan(plans.free)).toBe(false);
    expect(isPaidPlan(plans.pro)).toBe(true);
    expect(isPaidPlan(plans.team)).toBe(true);
    expect(isPaidPlan(plans.enterprise)).toBe(true);
  });

  it("quotes every price in one currency", () => {
    expect(BILLING_CURRENCY).toBe("usd");
  });
});

describe("the plan copy", () => {
  it("formats a monthly price with the period it is charged over", () => {
    expect(formatPlanPrice(plans.pro)).toBe("$12");
    expect(formatPlanPeriod(plans.free)).toBe("forever");
    expect(formatPlanPeriod(plans.pro)).toBe("/ month");
    expect(formatPlanPeriod(plans.team)).toBe("/ month per member");
  });

  it("states the included credits from the plan's own number", () => {
    expect(planCredits(plans.free)).toBe("20 credits per month");
    expect(planCredits(plans.pro)).toBe("500 credits per month");
    expect(planCredits(plans.team)).toBe("500 credits per member / month");
    expect(planCredits(plans.enterprise)).toBe("2,000 credits per member / month");
  });

  it("states the workspace allowance from the plan's own limit", () => {
    expect(planWorkspaces(plans.free)).toBe("Up to 3 workspaces");
    expect(planWorkspaces(plans.pro)).toBe("Unlimited workspaces");
  });

  it("lets only a paid plan be billed per member", () => {
    for (const plan of Object.values(plans)) {
      if (plan.perSeat) expect(plan.priceUsd).toBeGreaterThan(0);
    }
  });
});
