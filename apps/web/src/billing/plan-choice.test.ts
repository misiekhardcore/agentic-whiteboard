import { plans } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { planSignUpPath, requestedPlan } from "./plan-choice";

describe("a plan chosen on the landing page", () => {
  it("is read only from a catalog id", () => {
    expect(requestedPlan("team")?.id).toBe("team");
    expect(requestedPlan("gold")).toBeUndefined();
    expect(requestedPlan(["pro"])).toBeUndefined();
    expect(requestedPlan(undefined)).toBeUndefined();
  });

  it("survives sign-up as the destination's plan parameter", () => {
    expect(planSignUpPath(plans.team)).toBe("/sign-up?redirectTo=%2Fworkspaces%3Fplan%3Dteam");
  });

  it("carries a personal plan the same way", () => {
    expect(planSignUpPath(plans.pro)).toBe("/sign-up?redirectTo=%2Fworkspaces%3Fplan%3Dpro");
  });

  it("sends someone choosing the free plan to a plain sign-up", () => {
    expect(planSignUpPath(plans.free)).toBe("/sign-up");
  });
});
