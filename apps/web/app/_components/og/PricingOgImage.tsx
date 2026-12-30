import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PLANS } from "@v2/capabilities";
import { ImageResponse } from "next/og";

import { OG_SIZE } from "./BrandOgImage";

import { landing } from "@/app/_data/landing";
import { BRAND_COLORS, BRAND_NAME } from "@/src/brand";
import { formatPrice } from "@/src/ui/billing/formatPlan";

export const PRICING_OG_ALT = landing.pricing.meta.ogAlt;

export function renderPricingOgImage() {
  const mark = readFileSync(join(process.cwd(), "public/brand/icons/icon-192.png")).toString(
    "base64",
  );
  const { meta, title } = landing.pricing;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: BRAND_COLORS.paper,
        padding: 72,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori renders this, not the DOM */}
        <img src={`data:image/png;base64,${mark}`} alt="" width={104} height={104} />
        <div
          style={{
            display: "flex",
            fontSize: 60,
            fontWeight: 700,
            letterSpacing: -1,
            color: BRAND_COLORS.ink,
          }}
        >
          {BRAND_NAME}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div
          style={{
            display: "flex",
            fontSize: 50,
            fontWeight: 700,
            lineHeight: 1.15,
            maxWidth: 960,
            color: BRAND_COLORS.ink,
          }}
        >
          {meta.ogTitle}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 26,
            lineHeight: 1.45,
            maxWidth: 900,
            color: "#5d6670",
          }}
        >
          {title}
        </div>
      </div>
      <div style={{ display: "flex", gap: 20 }}>
        {PLANS.map((plan) => (
          <div
            key={plan.id}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              flex: 1,
              padding: 20,
              borderRadius: 20,
              border: "2px solid #d9dde1",
              backgroundColor: "#ffffff",
            }}
          >
            <div
              style={{ display: "flex", fontSize: 28, fontWeight: 700, color: BRAND_COLORS.ink }}
            >
              {plan.name}
            </div>
            <div style={{ display: "flex", fontSize: 20, color: "#5d6670" }}>
              {formatPrice(plan)}
            </div>
          </div>
        ))}
      </div>
    </div>,
    OG_SIZE,
  );
}
