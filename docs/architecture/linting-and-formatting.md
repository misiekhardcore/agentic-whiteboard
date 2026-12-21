# Linting and formatting

Status: accepted
Date: 2026-11-13

## Context

The app shipped with the default `eslint-config-next` setup and no formatter.
That caught the Next.js-specific mistakes but nothing about types, imports,
tests, or whitespace, so style drifted per file and review spent time on things
a tool should decide. The sibling `konopskidev` project already runs a strict,
type-aware ESLint plus Prettier pipeline; this record adopts that shape here,
adapted to this project's tools (Next 16, ESLint 9, Vitest, Playwright).

## Decisions

| Area            | Decision                                                                                                           | Why                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Lint base       | `@eslint/js`, `eslint-config-next` core-web-vitals + TypeScript                                                    | Keep the framework rules that understand App Router and React.                                                                      |
| Types           | `typescript-eslint` `recommendedTypeChecked` with `projectService`                                                 | Type-aware rules catch the bugs plain lint misses (floating promises, unsafe `any`, unhandled switch unions).                       |
| Imports         | `eslint-plugin-import-x` order and duplicate rules                                                                 | One import order, enforced automatically instead of by review.                                                                      |
| Tests           | `@vitest/eslint-plugin` for `*.test.ts`, `eslint-plugin-playwright` for `e2e/**`                                   | Each runner gets its own rules instead of one loose shared config.                                                                  |
| Formatting      | Prettier as the single source of truth, wired into ESLint last                                                     | `eslint-plugin-prettier/recommended` disables conflicting rules and reports unformatted code as a lint error, so there is one gate. |
| Style           | 100 columns, double quotes, semicolons, trailing commas, LF, Tailwind class sorting                                | Matches the existing code so the rollout is formatting-only where possible; Tailwind v4 reads `app/globals.css`.                    |
| Hooks           | Husky `pre-commit` → `lint-staged` (whole-project `tsc`, then `eslint --fix` + `prettier --write` on staged files) | Keeps the branch green without waiting for CI.                                                                                      |
| CI              | `format:check`, `lint`, `tsc`, `test`, `build` before E2E                                                          | Every gate is reproducible locally with one script.                                                                                 |
| Boundaries      | `import-x/no-restricted-paths` zones mirroring [module-boundaries](module-boundaries.md)                           | The layering contract fails lint, not review; [lib/architecture.test.ts](../../lib/architecture.test.ts) asserts it again.          |
| Generated types | `lint` and `tsc` run `next typegen` first                                                                          | Type-aware linting needs `PageProps` and the route types, which Next generates into `.next/types`; a fresh checkout has none.       |

### Rule calibrations

Two type-aware rules are configured rather than left at their defaults:

- `@typescript-eslint/switch-exhaustiveness-check` uses
  `considerDefaultExhaustiveForUnions: true`. The Stripe webhook switches over
  `event.type`, a union that grows with every Stripe API release and whose
  unhandled members are intentionally ignored.
- `playwright/no-conditional-in-test` and `no-skipped-test` are off for `e2e/`.
  The suite deliberately branches on what the environment provides (Stripe test
  keys, optional payment-form fields) and skips checkout with an explicit
  reason when the keys are absent.

### JSX attribute expressions

`react/jsx-no-leaked-render` is wrapped by the local `v2-react` rule in
`@v2/config` so it checks JSX children only and skips JSX attribute values. The
upstream autofix can add coercion around an attribute expression and corrupt the
markup, while an attribute value is already handled by prop typing and the
component contract.

### Two gates for the module boundaries

Lint zones and `lib/architecture.test.ts` enforce the same dependency direction
from different angles, and both are kept:

- `import-x/no-restricted-paths` resolves imports, so it catches a zone
  violation in the editor and in CI with the file and the rule named. It works
  on `@/...` and relative specifiers and knows about `except` lists.
- The test reads the import lines itself, so it also covers a module no build
  step touches in that pass (a test-only helper, a route behind a flag) and it
  states the kernel's allow-list explicitly.

A new layer or context means adding it to both lists. That duplication is the
point: a single gate is one config edit away from allowing what it should not.

Each zone was verified by introducing the violation it forbids and watching lint
fail: a `lib/capabilities` core file importing a context (and `identity/actor`
still allowed), a surface importing its workspace, `lib/...` importing `@/app`,
and a client-safe module importing `@/lib/db`.

### Why the boundary zones need a resolver

`no-restricted-paths` compares _resolved_ files, so it depends on the import
resolver. With Node's resolver alone, neither `@/...` nor an extensionless
relative import resolves, and the rule silently allows every violation — which
is what happened when the zones were first added: they were green and did
nothing. `eslint-import-resolver-typescript` (pointed at [tsconfig.json](../../tsconfig.json))
fixes that, and it stays a dev dependency because the gate is worthless without
it.

Two consequences to keep in mind when editing the zones:

- `except` entries resolve **against the zone's `from`** and must be descendants
  of it, so `from: ["./lib/identity"], except: ["./actor.ts"]` allows exactly
  `lib/identity/actor/index.ts` (or the `./actor.ts` file, before that layer
  became a folder). Without the extension the path never matches.
- A zone's `from` list cannot mix globs and paths, which is why the client-safe
  rule is two zones: server packages, then `./lib/db/**` (importing the adapter
  reaches `pg` even though the file never names it).

### Rule calibrations for the boundaries

The `clientSafeFiles` list and the `CLIENT_SAFE` patterns are deliberately
identical. A module ships to the browser when its context gives it a presenter,
so a new `presentation/` folder is added in both places rather than matched by a
`**/presentation/**` glob that would also cover a server file.

Everything else stays at the strict preset. `no-base-to-string` surfaced a real
issue in every server action: `String(formData.get(...))` can stringify a
`File` into `"[object File]"`. Those reads now go through
[`formString`](../../lib/shared/form-data/index.ts), which returns text only and is
covered by a unit test.
