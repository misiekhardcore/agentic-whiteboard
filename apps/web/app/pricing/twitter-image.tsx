import { renderPricingOgImage } from "../_components/og/PricingOgImage";

import { OG_SIZE, PRICING_OG_ALT } from "@/src/og";

export const alt = PRICING_OG_ALT;
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return renderPricingOgImage();
}
