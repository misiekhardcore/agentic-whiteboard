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
  const { meta } = landing.pricing;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: BRAND_COLORS.paper,
        padding: 56,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori renders this, not the DOM */}
        <img src={`data:image/png;base64,${mark}`} alt="" width={60} height={60} />
        <div
          style={{
            display: "flex",
            fontSize: 38,
            fontWeight: 700,
            letterSpacing: -0.5,
            color: BRAND_COLORS.ink,
          }}
        >
          {BRAND_NAME}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 36,
          fontWeight: 700,
          lineHeight: 1.15,
          color: BRAND_COLORS.ink,
        }}
      >
        {meta.ogTitle}
      </div>
      <div style={{ display: "flex", gap: 16 }}>
        {PLANS.map((plan) => (
          <div
            key={plan.id}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              flex: 1,
              padding: 18,
              borderRadius: 16,
              border: "2px solid #d9dde1",
              backgroundColor: "#ffffff",
            }}
          >
            <div
              style={{ display: "flex", fontSize: 24, fontWeight: 700, color: BRAND_COLORS.ink }}
            >
              {plan.name}
            </div>
            <div style={{ display: "flex", fontSize: 17, color: "#5d6670" }}>
              {formatPrice(plan)}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                marginTop: 4,
                fontSize: 14,
                lineHeight: 1.3,
                color: "#333b43",
              }}
            >
              {plan.features.map((feature) => (
                <div key={feature} style={{ display: "flex", gap: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      width: 6,
                      height: 6,
                      marginTop: 7,
                      borderRadius: 3,
                      backgroundColor: BRAND_COLORS.ink,
                    }}
                  />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>,
    OG_SIZE,
  );
}
