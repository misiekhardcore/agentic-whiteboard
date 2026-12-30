import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isRecord } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { pricingMetadata } from "./pricingMetadata";
import { siteMetadata } from "./siteMetadata";

function imageUrls(value: unknown): string[] {
  const images = isRecord(value) ? value.images : undefined;
  if (images === undefined) return [];
  const list = Array.isArray(images) ? images : [images];

  return list.map((image) => {
    if (typeof image === "string") return image;
    if (isRecord(image) && typeof image.url === "string") return image.url;
    return "";
  });
}

describe("the pricing page metadata", () => {
  it("names a pricing-specific title, description and card", () => {
    const title: unknown = pricingMetadata.title;
    const openGraph: unknown = pricingMetadata.openGraph;
    const twitter: unknown = pricingMetadata.twitter;

    expect(String(isRecord(title) ? title.default : title)).toContain("Pricing");
    expect(isRecord(title) ? title.default : title).not.toBe(siteMetadata.title);
    expect(pricingMetadata.description).toBeTruthy();
    expect(pricingMetadata.description).not.toBe(siteMetadata.description);
    expect(pricingMetadata.alternates).toEqual({ canonical: "/pricing" });
    expect(isRecord(openGraph) ? openGraph.url : undefined).toBe("/pricing");
    expect(isRecord(openGraph) ? openGraph.type : undefined).toBe("website");
    expect(isRecord(openGraph) ? openGraph.siteName : undefined).toBe("WorkspAIce");
    expect(isRecord(twitter) ? twitter.card : undefined).toBe("summary_large_image");
  });

  it("points og:image and twitter:image at its own png routes", () => {
    const ogImage = imageUrls(pricingMetadata.openGraph)[0] ?? "";
    const twitterImage = imageUrls(pricingMetadata.twitter)[0] ?? "";

    expect(ogImage).toContain("/pricing/");
    expect(twitterImage).toContain("/pricing/");
    expect(ogImage).not.toBe("/");
    expect(twitterImage).not.toBe("/");
    expect(ogImage).not.toContain("twitter-image");

    for (const url of [ogImage, twitterImage]) {
      const routePath = url.split("?")[0] ?? "";
      const file = join(process.cwd(), "app", `${routePath.slice(1)}.tsx`);

      expect(existsSync(file), `${routePath} has a route file`).toBe(true);
      expect(readFileSync(file, "utf8")).toContain('contentType = "image/png"');
    }
  });
});
