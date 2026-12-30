import type { MetadataRoute } from "next";

import { publicSiteUrl } from "@/src/brand";

export default function robots(): MetadataRoute.Robots {
  const origin = publicSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing"],
        disallow: ["/workspaces", "/dashboard/", "/invite/", "/api/"],
      },
    ],
    sitemap: new URL("/sitemap.xml", origin).toString(),
    host: origin,
  };
}
