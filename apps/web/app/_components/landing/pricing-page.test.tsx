import { plansFor } from "@v2/capabilities";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PricingPage } from "./pricing-page";

import { landing } from "@/app/_data/landing";
import { planSignUpPath } from "@/src/billing/plan-choice";
import { routes } from "@/src/routes";

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

describe("the pricing page", () => {
  it("reuses the pricing section and renders the catalog's personal plans", () => {
    const markup = renderToStaticMarkup(<PricingPage />);
    const text = textOf(markup);

    expect(text).toContain(landing.pricing.title);

    for (const plan of plansFor("person")) {
      expect(text).toContain(plan.name);
      expect(markup).toContain(`href="${planSignUpPath(plan)}"`);
    }
  });

  it("is linked from the header and the footer", () => {
    const markup = renderToStaticMarkup(<PricingPage />);
    const links = markup.match(new RegExp(`href="${routes.pricing}"`, "g")) ?? [];

    expect(links.length).toBeGreaterThanOrEqual(2);
  });
});
