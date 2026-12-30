import type { MetadataRoute } from "next";

import { publicSiteUrl } from "@/src/brand";
import { routes } from "@/src/routes";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: new URL(routes.landing, publicSiteUrl()).toString(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: new URL(routes.pricing, publicSiteUrl()).toString(),
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];
}
