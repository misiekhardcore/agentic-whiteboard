import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BrandLockup } from "./BrandLockup";

describe("BrandLockup", () => {
  it("shows the logo and the wordmark with the AI gradient", () => {
    const markup = renderToStaticMarkup(<BrandLockup />);

    expect(markup).toContain('src="/brand/mark.svg"');
    expect(markup).toContain("Worksp");
    expect(markup).toContain("brand-gradient");
    expect(markup).toContain(">AI</span>");
    expect(markup).toContain("ce");
  });

  it("links the lockup when it has an href", () => {
    const markup = renderToStaticMarkup(<BrandLockup href="/dashboard" />);

    expect(markup).toContain('href="/dashboard"');
  });
});
