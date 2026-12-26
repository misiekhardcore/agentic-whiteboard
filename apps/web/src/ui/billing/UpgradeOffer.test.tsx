import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";

import { UpgradeOffer } from "./UpgradeOffer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

function renderOffer(): string {
  return renderToStaticMarkup(
    <ChangesProvider>
      <UpgradeOffer planName="Free" upgrade={{ planId: "pro", name: "Pro" }} />
    </ChangesProvider>,
  );
}

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("the upgrade offer", () => {
  it("highlights the plan the person is on and names the plan with more credits", () => {
    const markup = renderOffer();
    const text = textOf(markup);

    expect(text).toContain("Free");
    expect(text).toContain("Current plan");
    expect(text).toContain("Pro");
  });

  it("opens the checkout of the plan it offers", () => {
    const markup = renderOffer();

    expect(markup).toContain('name="planId"');
    expect(markup).toContain('value="pro"');
    expect(textOf(markup)).toContain("Upgrade to Pro");
  });

  it("says the upgrade raises the limit now and keeps the credits already used", () => {
    const markup = renderOffer();

    expect(textOf(markup)).toContain(
      "Upgrading raises the limit now and keeps the credits already used this period.",
    );
  });
});
