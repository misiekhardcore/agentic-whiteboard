import type { MetadataRoute } from "next";

import { publicSiteUrl } from "@/src/brand";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: new URL("/", publicSiteUrl()).toString(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: new URL("/pricing", publicSiteUrl()).toString(),
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];
}
