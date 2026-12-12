import { describe, expect, it } from "vitest";

import {
  creditBudget,
  creditsForTokens,
  exhaustionMessage,
  runBudget,
  RUN_CREDIT_GRANT,
  TOKENS_PER_CREDIT,
  upgradePath,
} from "./credits";
import { defaultPlan, planById } from "./plans";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const usage = (used: number, reserved = 0) => ({ used, reserved });

describe("credits", () => {
  it("counts a thousand tokens as one credit and rounds a part up", () => {
    expect(TOKENS_PER_CREDIT).toBe(1_000);
    expect(creditsForTokens(0)).toBe(0);
    expect(creditsForTokens(1)).toBe(1);
    expect(creditsForTokens(1_000)).toBe(1);
    expect(creditsForTokens(1_001)).toBe(2);
    expect(creditsForTokens(-5)).toBe(0);
  });

  it("subtracts both used and reserved credits from the limit", () => {
    const budget = creditBudget(defaultPlan(), usage(21, 4));

    expect(budget).toEqual({
      limit: 60,
      used: 21,
      reserved: 4,
      remaining: 35,
      grant: RUN_CREDIT_GRANT,
    });
  });

  it("states one person's allowance even on a per-seat plan", () => {
    const team = planById("team");
    if (team === null) throw new Error("the team plan is missing");

    expect(creditBudget(team, usage(210)).limit).toBe(1500);
  });

  it("allows a run while the remaining allowance fits its grant", () => {
    const periodEnd = inDays(9);
    const budget = runBudget(defaultPlan(), usage(55), "person", periodEnd);

    expect(budget.allowed).toBe(true);
    expect(budget.remaining).toBe(5);
    expect(budget.periodEnd).toBe(periodEnd);
  });

  it("blocks a run, names the figures, the reset date and the upgrade path", () => {
    const periodEnd = inDays(9);
    const budget = runBudget(defaultPlan(), usage(58, 1), "person", periodEnd);

    expect(budget.allowed).toBe(false);

    const message = exhaustionMessage(budget);
    expect(message).toContain("1 of 60 credits left");
    expect(message).toContain("58 used, 1 reserved");
    expect(message).toContain(periodEnd.slice(0, 10));
    expect(message).toContain("Upgrade to Pro");
  });

  it("names the organization plan as the upgrade for an organization", () => {
    expect(upgradePath(defaultPlan(), "organization")).toEqual({ planId: "team", name: "Team" });
    expect(upgradePath(planById("enterprise") ?? defaultPlan(), "organization")).toBeNull();
  });

  it("has no period end before an entitlement exists", () => {
    const budget = runBudget(defaultPlan(), usage(0), "person", null);

    expect(budget.allowed).toBe(true);
    expect(budget.periodEnd).toBeNull();
  });
});
