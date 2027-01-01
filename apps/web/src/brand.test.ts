import { afterEach, describe, expect, it, vi } from "vitest";

import { publicSiteUrl } from "./brand";

describe("the public origin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is the configured origin without a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://workspaice.app/");
    expect(publicSiteUrl()).toBe("https://workspaice.app");
  });

  it("falls back to local development rather than failing a build", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not a url");
    expect(publicSiteUrl()).toBe("http://localhost:3000");
  });

  it("refuses a non-http scheme", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "javascript:alert(1)");
    expect(publicSiteUrl()).toBe("http://localhost:3000");
  });
});
