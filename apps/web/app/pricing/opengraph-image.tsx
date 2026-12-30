import { OG_SIZE } from "../_components/og/BrandOgImage";
import { PRICING_OG_ALT, renderPricingOgImage } from "../_components/og/PricingOgImage";

export const alt = PRICING_OG_ALT;
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return renderPricingOgImage();
}
