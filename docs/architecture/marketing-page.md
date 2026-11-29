# A stranger can read what this is before signing up

Status: accepted
Date: 2026-11-29

## Context

v2's root redirected everyone, signed out or not, into the workspaces index, so
a stranger arriving at the deployed product was bounced into sign-in and had no
page saying what the product is, who it is for, or what it costs. Search engines
and link previews had nothing to read, and the plan catalog that v1 kept in
`lib/billing/plans` had no v2 home even though #96 (checkout) and #86 (credits)
both need one.

This record covers #97. It is the only surface in the epic that needs no actor.

## Decisions

| Area              | Decision                                                                                                                                                         | Why                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root by session   | `app/page.tsx` resolves the actor; signed out renders the landing page, signed in redirects to `/workspaces`. The proxy no longer matches `/`.                     | A public page must not sit behind the edge gate, and one session read decides the split rather than a cookie's presence.                                      |
| Sections          | v1's page, section for section: hero, audience strip, how it works, the surfaces, plans, closing call to action, footer.                                           | The ticket asks for v1's design and information, not a new pitch.                                                                                            |
| Surfaces          | Canvas, Docs and Agent edits are rendered as markup of the product, not screenshots: the canvas diagram, the doc with its agent actions, and a proposed change.    | A screenshot goes stale in the other theme and at another width; markup follows both and needs no image asset.                                                |
| Copy              | Every sentence lives in `app/_data/landing/*`; components hold layout only.                                                                                       | A wording change touches one data module and never a component's structure.                                                                                  |
| Plan catalog      | Prices, included credits, limits, capabilities and the copy formatters live in `packages/contracts/src/plans.ts`; plan cards and the JSON-LD offer read it.        | #96's billing page, checkout and entitlement rules need one module, and the capability kernel may import contracts but not app code.                          |
| Plan numbers      | v1's agreed prices ($0 / $12 / $12 per member / $20 per member) and its monthly allowance counts (20 / 500 / 500 / 2,000) are carried over as credits.            | The unit changed when credits replaced prompts (#86); the counts are the only agreed figures. One module is the edit when #96 fixes the final sheet.          |
| Plan hand-off     | A paid plan's call to action is `sign-up?redirectTo=/workspaces?plan=<id>`, built by `src/billing/plan-choice.ts`. The landing page never invents a checkout URL. | Checkout belongs to #96; carrying the choice in the destination's query keeps it through sign-up without linking a route that would 404.                     |
| Crawl surface     | One brand source (`src/brand.ts`), site and home metadata, `robots.txt`, a one-entry sitemap, a manifest with install icons, and Open Graph / Twitter images.      | A product link pasted into a chat is often the first impression; the crawl policy names only the public route.                                                |
| Private routes    | `(app)` and `(auth)` carry `noindex, nofollow` and drop the canonical; robots disallows `/workspaces`, `/dashboard/`, `/invite/` and `/api/`.                     | The landing page is the only search result; a private page inheriting `/`'s canonical would be read as a duplicate.                                          |
| Theme             | `ThemeProvider` mounts at the root, the landing header carries the three-state switcher, and both token sets are the library's.                                   | "Light and dark both" is a property of the page, and the question is not only an OS preference.                                                              |
| Footer            | v1's columns and legal strip, linking only routes that exist.                                                                                                     | v1 shipped no privacy or terms page, so the footer does not point at a 404; a legal page is a separate ticket.                                                |

## Consequences

- A signed-in visit to `/` costs one redirect; a signed-out visit never touches
  the database.
- A price or credit change is one edit in `@v2/contracts`; a test renders every
  plan card and fails on any number the catalog does not define.
- The plan choice survives sign-up in `?plan=`, so #96 can read it when it lands
  the billing page and open checkout there.
- Adding a public page is a routes-table entry, data module and section; the
  signed-in shell is untouched.

## Deferred

- The checkout leg and the billing page (#96), and the credits ledger behind the
  included allowance (#86).
- Legal pages: privacy and terms have no copy or route yet.
- A real canvas surface in the showcase (#77); the mock is markup of the
  intended surface and is replaced when the canvas ships.
- A contrast and keyboard audit beyond the shared tokens, focus ring, landmarks,
  skip-free single-page tab order and the plan tabs' own keyboard support.
