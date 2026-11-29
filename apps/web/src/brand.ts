/**
 * The product's name and the copy metadata shares.
 *
 * One module holds what a person reads, so the landing page, the manifest, the
 * social card and the footer cannot disagree about the name or the sentence.
 */
export const BRAND_NAME = "Agentic Whiteboard";
export const BRAND_SHORT_NAME = "Agentic Whiteboard";
export const BRAND_TAGLINE =
  "An infinite canvas where you and your agents sketch, map and refine ideas together.";
export const BRAND_DESCRIPTION =
  "An infinite canvas where you and your agents sketch, map and refine ideas together, from a messy first thought to a plan you can ship.";
export const BRAND_HOME_TITLE =
  "Agentic Whiteboard — An agentic workspace for whatever you’re building";
export const BRAND_PUBLISHER = "Agentic Whiteboard";
export const BRAND_APPLICATION_CATEGORY = "productivity";
export const BRAND_OG_ALT =
  "Agentic Whiteboard: an infinite canvas where people and agents draw the same idea.";

/**
 * Literal colours for surfaces that cannot read CSS: the web manifest, theme
 * colour tags and the rasterised social card. They mirror `--background`,
 * `--foreground` and the brand gradient in `app/globals.css`.
 */
export const BRAND_COLORS = {
  paper: "#fbfbfa",
  ink: "#1d2329",
  darkPaper: "#14181c",
  darkInk: "#e6e9ec",
  aiFrom: "#e07d1d",
  aiTo: "#c02a8b",
} as const;

const DEVELOPMENT_ORIGIN = "http://localhost:3000";

/**
 * The public origin this deployment answers on, used by `metadataBase`,
 * canonical URLs, robots and the sitemap.
 *
 * It is deliberately separate from `BETTER_AUTH_URL`: one is where people and
 * crawlers find the site, the other is where auth callbacks land. A malformed
 * value falls back to local development rather than failing a build over an
 * environment variable.
 */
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
