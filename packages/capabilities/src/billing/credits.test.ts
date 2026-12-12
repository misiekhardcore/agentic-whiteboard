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
import type { Entitlement } from "./types";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

function entitlement(overrides: Partial<Entitlement> = {}): Entitlement {
  return {
    planId: "free",
    seats: 1,
    periodStart: inDays(-10),
    periodEnd: inDays(20),
    credits: { included: 60, used: 0 },
    reserved: 0,
    ...overrides,
  };
}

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
    const budget = creditBudget(
      defaultPlan(),
      entitlement({ credits: { included: 60, used: 21 }, reserved: 4 }),
    );

    expect(budget).toEqual({
      limit: 60,
      used: 21,
      reserved: 4,
      remaining: 35,
      grant: RUN_CREDIT_GRANT,
    });
  });

  it("ignores usage that belongs to another plan or an ended period", () => {
    const budget = creditBudget(defaultPlan(), entitlement({ planId: "pro" }));

    expect(budget).toMatchObject({ used: 0, reserved: 0, remaining: 60 });
  });

  it("allows a run while the remaining allowance fits its grant", () => {
    const active = entitlement({ credits: { included: 60, used: 55 } });
    const budget = runBudget(defaultPlan(), active, "person");

    expect(budget.allowed).toBe(true);
    expect(budget.remaining).toBe(5);
    expect(budget.periodEnd).toBe(active.periodEnd);
  });

  it("blocks a run, names the figures, the reset date and the upgrade path", () => {
    const active = entitlement({ credits: { included: 60, used: 58 }, reserved: 1 });
    const budget = runBudget(defaultPlan(), active, "person");

    expect(budget.allowed).toBe(false);

    const message = exhaustionMessage(budget);
    expect(message).toContain("1 of 60 credits left");
    expect(message).toContain("58 used, 1 reserved");
    expect(message).toContain(budget.periodEnd?.slice(0, 10) as string);
    expect(message).toContain("Upgrade to Pro");
  });

  it("names the organization plan as the upgrade for an organization", () => {
    expect(upgradePath(defaultPlan(), "organization")).toEqual({ planId: "team", name: "Team" });
    expect(upgradePath(planById("enterprise") ?? defaultPlan(), "organization")).toBeNull();
  });

  it("has no period end before an entitlement exists", () => {
    const budget = runBudget(defaultPlan(), null, "person");

    expect(budget.allowed).toBe(true);
    expect(budget.periodEnd).toBeNull();
  });
});
