import type { Metadata } from "next";

import { PricingPage } from "../_components/landing/pricing-page";
import { pricingMetadata } from "../metadata/pricingMetadata";
import { Providers } from "../providers";

export const metadata: Metadata = pricingMetadata;

export default function PricingRoute() {
  return (
    <Providers>
      <PricingPage />
    </Providers>
  );
}
