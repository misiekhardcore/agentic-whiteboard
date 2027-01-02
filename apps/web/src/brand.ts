export const BRAND_NAME = "WorkspAIce";
export const BRAND_SHORT_NAME = "WorkspAIce";
export const BRAND_WORDMARK = { lead: "Worksp", accent: "AI", trail: "ce" } as const;
export const BRAND_TAGLINE =
  "An infinite canvas where you and your agents sketch, map and refine ideas together.";
export const BRAND_DESCRIPTION =
  "An infinite canvas where you and your agents sketch, map and refine ideas together, from a messy first thought to a plan you can ship.";
export const BRAND_HOME_TITLE = "WorkspAIce — An agentic workspace for whatever you’re building";
export const BRAND_PUBLISHER = "WorkspAIce";
export const BRAND_APPLICATION_CATEGORY = "productivity";
export const BRAND_OG_ALT =
  "WorkspAIce: an infinite canvas where people and agents draw the same idea.";

export const BRAND_COLORS = {
  paper: "#fbfbfa",
  ink: "#1d2329",
  muted: "#4b5563",
  rule: "#9ca3af",
  codeBackground: "#f3f4f6",
  danger: "#b42318",
  darkPaper: "#14181c",
  darkInk: "#e6e9ec",
  aiFrom: "#e07d1d",
  aiTo: "#c02a8b",
} as const;

export const BRAND_HEADING_SIZES: Record<number, number> = {
  1: 20,
  2: 16,
  3: 14,
  4: 12.5,
  5: 12,
  6: 11,
};

const DEVELOPMENT_ORIGIN = "http://localhost:3000";

export function publicSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return DEVELOPMENT_ORIGIN;

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    return DEVELOPMENT_ORIGIN;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return DEVELOPMENT_ORIGIN;
  }

  return configured.replace(/\/+$/, "");
}
