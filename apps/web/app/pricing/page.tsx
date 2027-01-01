import type { Metadata } from "next";

import { Pricing } from "../_components/landing/pricing";
import { SiteFooter } from "../_components/landing/site-footer";
import { SiteHeader } from "../_components/landing/site-header";
import { pricingMetadata } from "../metadata/pricingMetadata";
import { Providers } from "../providers";

export const metadata: Metadata = pricingMetadata;

export default function PricingRoute() {
  return (
    <Providers>
      <div className="flex min-h-svh flex-col">
        <SiteHeader />
        <main className="flex-1">
          <Pricing />
        </main>
        <SiteFooter />
      </div>
    </Providers>
  );
}
