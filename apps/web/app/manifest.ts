import type { MetadataRoute } from "next";

import { BRAND_COLORS, BRAND_DESCRIPTION, BRAND_NAME, BRAND_SHORT_NAME } from "@/src/brand";

/**
 * The installable app. `start_url` leads into the workspaces index rather than
 * the marketing page, because someone who installs this already has an account;
 * a signed-out install is sent to sign-in first.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: BRAND_NAME,
    short_name: BRAND_SHORT_NAME,
    description: BRAND_DESCRIPTION,
    lang: "en",
    dir: "ltr",
    start_url: "/workspaces",
    scope: "/",
    display: "standalone",
    background_color: BRAND_COLORS.paper,
    theme_color: BRAND_COLORS.paper,
    categories: ["productivity", "business"],
    icons: [
      {
        src: "/brand/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
