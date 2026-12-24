import { isRecord } from "@v2/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import { homeMetadata } from "./metadata/homeMetadata";
import { siteMetadata } from "./metadata/siteMetadata";

describe("the landing page metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gives a link preview a real title, description, type and card", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://workspaice.app");

    const title: unknown = siteMetadata.title;
    const openGraph: unknown = siteMetadata.openGraph;
    const twitter: unknown = siteMetadata.twitter;

    expect(String(isRecord(title) ? title.default : null)).toContain("WorkspAIce");
    expect(typeof siteMetadata.description).toBe("string");
    expect(isRecord(openGraph) ? openGraph.type : undefined).toBe("website");
    expect(isRecord(openGraph) ? openGraph.siteName : undefined).toBe("WorkspAIce");
    expect(typeof (isRecord(openGraph) ? openGraph.title : undefined)).toBe("string");
    expect(typeof (isRecord(openGraph) ? openGraph.description : undefined)).toBe("string");
    expect(isRecord(openGraph) ? openGraph.url : undefined).toBe("/");
    expect(isRecord(twitter) ? twitter.card : undefined).toBe("summary_large_image");
    expect(typeof (isRecord(twitter) ? twitter.title : undefined)).toBe("string");
    expect(typeof (isRecord(twitter) ? twitter.description : undefined)).toBe("string");
    expect(siteMetadata.metadataBase).toBeInstanceOf(URL);
  });

  it("lets the landing page claim its own canonical", () => {
    expect(homeMetadata.alternates).toEqual({ canonical: "/" });
  });

  it("is the only public page: the root's own metadata keeps it indexable", () => {
    expect(siteMetadata.robots).toEqual({ index: true, follow: true });
  });
});
