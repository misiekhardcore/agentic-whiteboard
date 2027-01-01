import { describe, expect, it } from "vitest";

import { DEFAULT_PLAN_ID, PLANS, planById, plansFor } from "./plans";

describe("the plan catalog", () => {
  it("is the one place prices, credits, seats and features are defined", () => {
    expect(PLANS.map((plan) => plan.id)).toEqual(["free", "pro", "team", "enterprise"]);

    for (const plan of PLANS) {
      expect(plan.priceMonthlyCents).toBeGreaterThanOrEqual(0);
      expect(plan.creditsPerMonth).toBeGreaterThan(0);
      expect(plan.seatsIncluded).toBeGreaterThanOrEqual(1);
      expect(plan.features.length).toBeGreaterThan(0);
    }
  });

  it("starts every organization on the free plan, for zero and with credits", () => {
    expect(DEFAULT_PLAN_ID).toBe("free");
    expect(planById(DEFAULT_PLAN_ID)).toMatchObject({
      id: "free",
      priceMonthlyCents: 0,
      creditsPerMonth: 60,
      perSeat: false,
    });
  });

  it("keeps a personal plan and an organization plan in separate audiences", () => {
    expect(plansFor("person").map((plan) => plan.id)).toEqual(["free", "pro"]);
    expect(plansFor("organization").map((plan) => plan.id)).toEqual(["free", "team", "enterprise"]);
  });

  it("states a per-seat allowance for the per-seat plans and never a pool", () => {
    expect(planById("team")?.features).toContain("1,500 agent credits per seat each month");
    expect(planById("enterprise")?.features).toContain("6,000 agent credits per seat each month");

    for (const plan of PLANS) {
      expect(plan.features.join(" ").toLowerCase()).not.toContain("pool");
    }
  });

  it("gates PDF export on the paid plans only", () => {
    expect(planById("free")?.capabilities.pdfExport).toBe(false);

    for (const id of ["pro", "team", "enterprise"] as const) {
      expect(planById(id)?.capabilities.pdfExport, id).toBe(true);
    }
  });

  it("advertises PDF export on every paid plan and never on Free", () => {
    expect(planById("free")?.features).not.toContain("PDF export");

    for (const id of ["pro", "team", "enterprise"] as const) {
      expect(planById(id)?.features, id).toContain("PDF export");
    }
  });

  it("answers no plan for an unknown id rather than inventing one", () => {
    expect(planById("platinum")).toBeNull();
  });

  it("names the deployment variable a paid plan's provider price comes from", () => {
    for (const plan of PLANS.filter((candidate) => candidate.priceMonthlyCents > 0)) {
      expect(plan.providerPriceEnv).toBeTypeOf("string");
    }

    expect(planById("free")?.providerPriceEnv).toBeNull();
  });
});
