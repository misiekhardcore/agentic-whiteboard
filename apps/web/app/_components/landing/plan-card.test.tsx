import { formatPlanPrice, planCredits, plans, planWorkspaces, type Plan } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlanCard } from "./plan-card";

const PLAN_CARDS = Object.values(plans);

function textOf(plan: Plan): string {
  return renderToStaticMarkup(<PlanCard plan={plan} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * The independent source of truth is the catalog, not a literal in the test:
 * every number the card prints has to be one the catalog defines, so a
 * hard-coded price in the markup fails here.
 */
function catalogNumbers(plan: Plan): Set<string> {
  return new Set(
    [plan.priceUsd, plan.limits.creditsPerMonth, plan.limits.workspaces]
      .filter((value): value is number => value !== null)
      .map((value) => value.toLocaleString("en-US")),
  );
}

describe("a plan card", () => {
  it("prints the price, the credits and the workspace allowance from the catalog", () => {
    for (const plan of PLAN_CARDS) {
      const text = textOf(plan);

      expect(text, `${plan.name} price`).toContain(formatPlanPrice(plan));
      expect(text, `${plan.name} credits`).toContain(planCredits(plan));
      expect(text, `${plan.name} workspaces`).toContain(planWorkspaces(plan));
      expect(text, `${plan.name} name`).toContain(plan.name);
    }
  });

  it("prints no number the catalog does not define", () => {
    for (const plan of PLAN_CARDS) {
      const allowed = catalogNumbers(plan);
      const printed = textOf(plan).match(/\d[\d,]*/g) ?? [];

      for (const number of printed) {
        expect(allowed, `${plan.name} prints ${number}`).toContain(number);
      }
    }
  });
});
