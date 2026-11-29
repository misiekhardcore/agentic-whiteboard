import type { Viewport } from "next";

import { BRAND_COLORS } from "@/src/brand";

/** `themeColor` and `colorScheme` live in the viewport export, not metadata. */
export const siteViewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND_COLORS.paper },
    { media: "(prefers-color-scheme: dark)", color: BRAND_COLORS.darkPaper },
  ],
};
