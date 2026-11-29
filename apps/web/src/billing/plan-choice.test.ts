import { planById, type Plan, type PlanId } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { planDestinationPath, planSignUpPath, requestedPlan } from "./plan-choice";

function catalogPlan(id: PlanId): Plan {
  const plan = planById(id);
  if (plan === null) throw new Error(`${id} is missing from the catalog`);
  return plan;
}

describe("a plan chosen on the landing page", () => {
  it("is read only from a catalog id", () => {
    expect(requestedPlan("team")?.id).toBe("team");
    expect(requestedPlan("gold")).toBeUndefined();
    expect(requestedPlan(["pro"])).toBeUndefined();
    expect(requestedPlan(undefined)).toBeUndefined();
  });

  it("resumes at the Billing section that opens its checkout", () => {
    expect(planDestinationPath(catalogPlan("team"))).toBe("/dashboard/billing?plan=team");
  });

  it("survives sign-up as the destination's plan parameter", () => {
    expect(planSignUpPath(catalogPlan("team"))).toBe(
      "/sign-up?redirectTo=%2Fdashboard%2Fbilling%3Fplan%3Dteam",
    );
  });

  it("carries a personal plan the same way", () => {
    expect(planSignUpPath(catalogPlan("pro"))).toBe(
      "/sign-up?redirectTo=%2Fdashboard%2Fbilling%3Fplan%3Dpro",
    );
  });

  it("sends someone choosing the free plan to a plain sign-up", () => {
    expect(planSignUpPath(catalogPlan("free"))).toBe("/sign-up");
  });
});
