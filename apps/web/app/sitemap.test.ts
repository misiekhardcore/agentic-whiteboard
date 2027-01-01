import { afterEach, describe, expect, it, vi } from "vitest";

import sitemap from "./sitemap";

describe("sitemap", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists the landing and pricing pages on the configured origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://workspaice.app/");
    expect(sitemap()).toEqual([
      {
        url: "https://workspaice.app/",
        changeFrequency: "weekly",
        priority: 1,
      },
      {
        url: "https://workspaice.app/pricing",
        changeFrequency: "weekly",
        priority: 0.8,
      },
    ]);
  });

  it("never lists a signed-in route", () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.some((url) => url.includes("/dashboard"))).toBe(false);
    expect(urls.some((url) => url.includes("/workspaces"))).toBe(false);
    expect(urls.some((url) => url.includes("/invite"))).toBe(false);
  });
});
