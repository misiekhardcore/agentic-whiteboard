import type { Metadata } from "next";

import { landing } from "@/app/_data/landing";
import { BRAND_NAME } from "@/src/brand";
import { routes } from "@/src/routes";

const { meta } = landing.pricing;

export const pricingMetadata: Metadata = {
  title: meta.title,
  description: meta.description,
  alternates: { canonical: routes.pricing },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: routes.pricing,
    siteName: BRAND_NAME,
    title: meta.ogTitle,
    description: meta.description,
    images: [
      {
        url: routes.pricingOpenGraphImage,
        width: 1200,
        height: 630,
        alt: meta.ogAlt,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: meta.ogTitle,
    description: meta.description,
    images: [
      {
        url: routes.pricingTwitterImage,
        width: 1200,
        height: 630,
        alt: meta.ogAlt,
      },
    ],
  },
};
