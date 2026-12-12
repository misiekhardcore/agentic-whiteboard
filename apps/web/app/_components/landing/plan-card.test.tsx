import { PLANS, type Plan } from "@v2/capabilities";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlanCard } from "./plan-card";

import { formatCreditsPerMonth, formatPrice } from "@/src/ui/billing/formatPlan";

const PLAN_CARDS = PLANS;

function textOf(plan: Plan): string {
  return renderToStaticMarkup(<PlanCard plan={plan} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

function catalogNumbers(plan: Plan): Set<string> {
  const workspaces = plan.maxWorkspaces === null ? "" : `${plan.maxWorkspaces}`;
  const derived = `${formatPrice(plan)} ${formatCreditsPerMonth(plan.creditsPerMonth)} ${plan.seatsIncluded} ${workspaces}`;
  return new Set(derived.match(/\d[\d,]*/g) ?? []);
}

describe("a plan card", () => {
  it("prints the price, the credits and the features from the catalog", () => {
    for (const plan of PLAN_CARDS) {
      const text = textOf(plan);

      expect(text, `${plan.name} name`).toContain(plan.name);
      expect(text, `${plan.name} price`).toContain(formatPrice(plan));
      expect(text, `${plan.name} credits`).toContain(formatCreditsPerMonth(plan.creditsPerMonth));

      for (const feature of plan.features) {
        expect(text, `${plan.name} feature`).toContain(feature);
      }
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
