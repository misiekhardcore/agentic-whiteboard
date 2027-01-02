# Metadata and branding

The public surface search engines, social cards and install prompts read: one
brand source, one metadata source, and an explicit indexing policy.

## Sources of truth

| What                                   | Lives in                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------- |
| Name, tagline, description, home title | `apps/web/src/brand.ts`                                                    |
| Literal colours for non-CSS surfaces   | `apps/web/src/brand.ts` (`BRAND_COLORS`)                                   |
| Heading sizes for non-CSS surfaces     | `apps/web/src/brand.ts` (`BRAND_HEADING_SIZES`)                            |
| Public origin (`NEXT_PUBLIC_SITE_URL`) | `apps/web/src/brand.ts` (`publicSiteUrl`)                                  |
| Site metadata and viewport             | `apps/web/app/metadata/siteMetadata.ts`, `app/metadata/siteViewport.ts`    |
| Landing page metadata                  | `apps/web/app/metadata/homeMetadata.ts`                                    |
| Pricing page metadata                  | `apps/web/app/metadata/pricingMetadata.ts`                                 |
| Landing social card                    | `apps/web/app/_components/og/BrandOgImage.tsx` (Open Graph and Twitter)    |
| Pricing social card                    | `apps/web/app/_components/og/PricingOgImage.tsx` (reads the plan catalog)  |
| Social card size and alt text          | `apps/web/src/og.ts`                                                       |
| Mark geometry                          | `apps/web/public/brand/mark.svg`, mirrored by `apps/web/app/icon.svg`     |
| Install icons                          | `apps/web/public/brand/icons/`                                             |

`public/brand/mark.svg` is the one vector source: the landing header renders
that file, and the icons under `public/brand/icons/` are the committed
rasterisations, so the manifest has stable URLs.

The wordmark's gradient lives in `app/globals.css` (`--brand-ai-from`,
`--brand-ai-to`), amber into magenta. Social cards use solid magenta for those
letters because the image renderer does not reliably paint gradient text.

## Indexing policy

- The landing page and `/pricing` are the only indexable public routes and the
  only entries in the sitemap. Each carries its own canonical URL, Open Graph
  and Twitter metadata and a card image: the landing page describes the product
  and quotes the catalog's entry price in `SoftwareApplication` JSON-LD, while
  `/pricing` renders the plan cards and its card image reads every plan price
  from the same catalog.
- Signed-in pages (everything in the `(app)` route group: `/dashboard` and
  `/workspaces` with a workspace, its history and the archive), the auth pages
  and `/invite/:id` export `robots: { index: false, follow: false }`. The group
  layouts carry it so a new signed-in page inherits the directive. They also set
  `alternates.canonical` to `null`: inheriting the homepage canonical would tell
  a crawler the private page is a duplicate of the marketing page.
- Every page titles its own tab; no layout names one. The dashboard sets its
  title on the page because the group layout only provides the shell and the
  directive.
- `robots.txt` allows `/` and `/pricing` and disallows `/workspaces`,
  `/dashboard/`, `/invite/` and `/api/`, but deliberately allows the auth
  routes: a blocked URL cannot be read, so its `noindex` would never take
  effect and it could still be listed without a snippet.
- `robots.txt` is crawl management, not access control. Ownership is still
  enforced by the proxy and by the workspace queries.

## Deliberate omissions

- No `keywords`: search engines ignore the tag.
- No verification tokens: none exist yet. When one does, it belongs in
  `siteMetadata.verification`, sourced from an environment variable.
- No `lastModified` in the sitemap: a timestamp that moves on every deploy does
  not describe a content change.
- No manifest screenshots: the install prompt's screenshot assets described v1's
  dashboard, and the landing page is not the install target.

## The name

`WorkspAIce` is the name in the v2 shell, the landing page, the
manifest, emails and Stripe product names. Stable technical identifiers keep the
repository's original name: the npm package `agentic-whiteboard` and the
Postgres database and Docker service names. Renaming those is a data migration,
not branding.
