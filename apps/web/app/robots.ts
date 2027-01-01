import type { MetadataRoute } from "next";

import { publicSiteUrl } from "@/src/brand";
import { routes } from "@/src/routes";

export default function robots(): MetadataRoute.Robots {
  const origin = publicSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: [routes.landing, routes.pricing],
        disallow: [
          routes.workspaces,
          `${routes.dashboard}/`,
          `${routes.inviteBase}/`,
          `${routes.api}/`,
        ],
      },
    ],
    sitemap: new URL(routes.sitemap, origin).toString(),
    host: origin,
  };
}
