import { afterEach, describe, expect, it, vi } from "vitest";

import { homeMetadata } from "./metadata/homeMetadata";
import { siteMetadata } from "./metadata/siteMetadata";

describe("the landing page metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gives a link preview a real title, description, type and card", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://workspaice.app");

    const title = siteMetadata.title as { default?: unknown } | null;
    const openGraph = siteMetadata.openGraph as Record<string, unknown> | null;
    const twitter = siteMetadata.twitter as Record<string, unknown> | null;

    expect(String(title?.default)).toContain("Agentic Whiteboard");
    expect(typeof siteMetadata.description).toBe("string");
    expect(openGraph?.type).toBe("website");
    expect(openGraph?.siteName).toBe("Agentic Whiteboard");
    expect(typeof openGraph?.title).toBe("string");
    expect(typeof openGraph?.description).toBe("string");
    expect(openGraph?.url).toBe("/");
    expect(twitter?.card).toBe("summary_large_image");
    expect(typeof twitter?.title).toBe("string");
    expect(typeof twitter?.description).toBe("string");
    expect(siteMetadata.metadataBase).toBeInstanceOf(URL);
  });

  it("lets the landing page claim its own canonical", () => {
    expect(homeMetadata.alternates).toEqual({ canonical: "/" });
  });

  it("is the only public page: the root's own metadata keeps it indexable", () => {
    expect(siteMetadata.robots).toEqual({ index: true, follow: true });
  });
});
