import { describe, expect, it } from "vitest";

import { planInEffect } from "./access";
import { defaultPlan, planById } from "./plans";
import type { Entitlement } from "./types";

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const entitlement = (planId: Entitlement["planId"]): Entitlement => ({
  planId,
  seats: 1,
  periodStart: inDays(-10),
  periodEnd: inDays(20),
});

describe("the plan's workspace limit", () => {
  it("allows three workspaces on the free plan", () => {
    expect(defaultPlan().maxWorkspaces).toBe(3);
    expect(planById("free")?.maxWorkspaces).toBe(3);
  });

  it("puts no limit on a paid plan, which is null and not zero", () => {
    for (const id of ["pro", "team", "enterprise"] as const) {
      const plan = planById(id);
      expect(plan?.maxWorkspaces, id).toBeNull();
      expect(plan?.maxWorkspaces, id).not.toBe(0);
    }
  });

  it("quotes the free figure in the catalog's own features", () => {
    expect(planById("free")?.features).toContain("3 workspaces");
  });

  it("reads the limit from the plan in effect, paid while the period runs", () => {
    expect(planInEffect(entitlement("pro")).maxWorkspaces).toBeNull();
    expect(planInEffect(entitlement("free")).maxWorkspaces).toBe(3);
  });

  it("falls back to the free limit once the paid period ends", () => {
    const lapsed: Entitlement = { ...entitlement("pro"), periodEnd: inDays(-1) };

    expect(planInEffect(lapsed).maxWorkspaces).toBe(3);
  });
});
