# A stranger can read what this is before signing up

Status: accepted
Date: 2026-11-29

## Context

v2's root redirected everyone, signed out or not, into the workspaces index, so
a stranger arriving at the deployed product was bounced into sign-in and had no
page saying what the product is, who it is for, or what it costs. Search engines
and link previews had nothing to read, and the plan catalog that v1 kept in
`lib/billing/plans` had no v2 home.

This record covers #97. It is the only surface in the epic that needs no actor.

## Decisions

| Area              | Decision                                                                                                                                                         | Why                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root by session   | `app/page.tsx` resolves the actor; signed out renders the landing page, signed in redirects to `/workspaces`. The proxy no longer matches `/`.                     | A public page must not sit behind the edge gate, and one session read decides the split rather than a cookie's presence.                                      |
| Sections          | v1's page, section for section: hero, audience strip, how it works, the surfaces, plans, closing call to action, footer.                                           | The ticket asks for v1's design and information, not a new pitch.                                                                                            |
| Surfaces          | Canvas, Docs and Agent edits are rendered as markup of the product, not screenshots: the canvas diagram, the doc with its agent actions, and a proposed change.    | A screenshot goes stale in the other theme and at another width; markup follows both and needs no image asset.                                                |
| Copy              | Every sentence lives in `app/_data/landing/*`; components hold layout only.                                                                                       | A wording change touches one data module and never a component's structure.                                                                                  |
| Plan catalog      | Prices, included credits, seats and features live in the billing catalog (`packages/capabilities/src/billing/plans.ts`); the plan cards, the JSON-LD offer and the Billing section read it. | The page, checkout and entitlement rules read one module, so a landing card cannot quote a price the checkout does not charge. |
| Plan numbers      | The landing page quotes the billing catalog's figures and keeps no price, credit count or feature line of its own. | #96 settled the amounts and the copy formatters; one module is the only edit and a test fails on a number it does not define. |
| Plan hand-off     | A paid plan's call to action is `sign-up?redirectTo=/dashboard/billing?plan=<id>`, built by `src/billing/plan-choice.ts`. The Billing section reads `?plan=`, marks that card and opens its checkout. | The choice survives sign-up, and the landing page still never links a provider URL; checkout stays a server redirect. |
| Crawl surface     | One brand source (`src/brand.ts`), site and home metadata, `robots.txt`, a one-entry sitemap, a manifest with install icons, and Open Graph / Twitter images.      | A product link pasted into a chat is often the first impression; the crawl policy names only the public route.                                                |
| Private routes    | `(app)` and `(auth)` carry `noindex, nofollow` and drop the canonical; robots disallows `/workspaces`, `/dashboard/`, `/invite/` and `/api/`.                     | The landing page is the only search result; a private page inheriting `/`'s canonical would be read as a duplicate.                                          |
| Theme             | `ThemeProvider` mounts at the root, the landing header carries the three-state switcher, and both token sets are the library's.                                   | "Light and dark both" is a property of the page, and the question is not only an OS preference.                                                              |
| Footer            | v1's columns and legal strip, linking only routes that exist.                                                                                                     | v1 shipped no privacy or terms page, so the footer does not point at a 404; a legal page is a separate ticket.                                                |

## Consequences

- A signed-in visit to `/` costs one redirect; a signed-out visit never touches
  the database.
- A price or credit change is one edit in `packages/capabilities`; a test
  renders every plan card and fails on any number the catalog does not define.
- The plan choice survives sign-up in `?plan=`, and the Billing section reads it
  to mark the card whose checkout finishes the purchase.
- Adding a public page is a routes-table entry, data module and section; the
  signed-in shell is untouched.
- Accessibility is checked rather than reviewed: `palette.test.ts` reads the
  shipped design tokens and fails on any text/token pair below the WCAG AA
  ratio in either theme, and `landing-keyboard.spec.ts` walks the real tab
  order, asserting a visible focus indicator on every control and the plan
  tabs' arrow-key switching.

## Deferred

- The credits ledger behind the included allowance (#86).
- Legal pages: privacy and terms have no copy or route yet.
- A real canvas surface in the showcase (#77); the mock is markup of the
  intended surface and is replaced when the canvas ships.
