# WorkspAIce — agent guide (v2)

v2 rebuilds the product as a pnpm workspace: `packages/contracts`,
`packages/capabilities`, `packages/db`, `packages/config`, `apps/web` and
`apps/agent`. The design of record is
[docs/architecture/platform-layers.md](docs/architecture/platform-layers.md),
and the vocabulary is [docs/ubiquitous-language.md](docs/ubiquitous-language.md).
Read the relevant record before changing a boundary.

## Working agreement

1. **Research.** Read the package that owns the area and the architecture
   record behind it. For anything Next.js-specific, read the guides in
   `apps/web/node_modules/next/dist/docs/` first — this version differs from
   older releases.
2. **Model the domain.** Name the capability, the datasets its `changes` names
   (or none, for a read), what the agent is answered instead of acting, and the
   row its `authorize` step returns. A behaviour change is a capability change.
3. **Implement test-first.** Always follow TDD: red, green, refactor. The room
   owner's conformance suite is the example: the fake passes it, and every real
   owner must too.
4. **Cover features with end-to-end tests.** Every feature has e2e coverage,
   either by extending an existing spec or by adding a new one.
5. **Check frontend changes in the real app.** Run the app, test the change
   there, and present the user with screenshots of the result.
6. **Verify.** Run `pnpm verify` and report what passed, failed or could not run.
   `pnpm test:int` and `pnpm test:e2e` need services; say when they could not run.
   The layers and the rule for where a test belongs are in
   [docs/architecture/testing.md](docs/architecture/testing.md).

## Invariants

- **One owner per fact.** Content lives in a room owner behind `RoomOwnerPort`;
  metadata lives in Postgres. Nothing updates a document body in SQL, and no
  page holds a second copy of content.
- **One invocation path.** Every caller goes through `invoke`. `authorize`
  loads and returns the row the handler uses; `null` means not found. Refusals
  are values, not exceptions.
- **One authorization function.** `can(actor, action, resource)` is
  table-driven for people and agents alike. A capability never checks policy
  itself, and a route never re-implements it.
- **Changes, not risk flags.** A capability that declares `changes` is a write,
  collected and committed through the approval path; one that declares none is a
  read and runs during reasoning.
- **The kernel stays pure.** `packages/capabilities` imports no framework, no
  database client and no app. `packages/db` alone may name a database client or
  contain DDL/SQL.
- **Shared tooling.** Every package extends `@v2/config/tsconfig.base.json` and
  uses the shared ESLint and Vitest presets. Copying a preset fails the
  boundary suite.
- **No comments.** Source carries no comments; the shared ESLint preset rejects
  them, `eslint-disable` and `@ts-expect-error` directives aside.
  Name the code so it states the fact itself, and record a decision the code
  cannot show in `docs/architecture/` — see
  [comment-free-code](docs/architecture/comment-free-code.md).

## Tracker

The work is planned on the
[WorkspAIce project](https://github.com/users/misiekhardcore/projects/7), not in
a list inside an issue. The project is the plan.

- A new issue joins the project in `Backlog`.
- `Ready` means no open blocker. Claim a ticket by assigning it.
- Then move it to `In progress`; a PR moves it to `In review`; a merge, `Done`.
- A PR names the issue it works on in the issue's `Development` section. A
  closing keyword such as `Closes #151` links only when the PR targets the
  default branch, which is `main`. We tend to work using epic branches, so link the PR
  with the `addCloseIssueReferences` GraphQL mutation on the issue, and check
  that the PR's `closingIssuesReferences` names the issue before you ask for
  review.
- Keep the issue and the PR current on every push. The description says what
  the branch now does and how it was checked. Tick an issue checkbox when the
  push completes its work, never before the push.
- Blocking is the native blocked-by edge. Never write the order into prose.
- A wave is a milestone: `Wave 1`, `Wave 2`, `Wave 3`. `Wave 1` is the frontier.
- A ticket takes the milestone after the wave of the ticket that blocks it.
- Views: `Kanban`, `Ready to claim`, `Blocked`, `All issues`, `Roadmap`.

## Commands

```bash
pnpm verify        # format:check, lint, typecheck, test:unit, build
pnpm format        # Prettier write
pnpm lint          # ESLint in every package
pnpm typecheck     # tsc in every package (web runs next typegen first)
pnpm test:unit     # Vitest in every package; no Postgres, Redis or Chromium
pnpm test:int      # Vitest against real services; needs the data services
pnpm test          # both layers, package by package
pnpm build         # Next build and the agent bundle
pnpm db:up         # the stack via compose (:54322)
pnpm db:up --services db,redis  # only the data services, for test:int
pnpm db:setup      # migrate + seed the demo workspace, then the policies
pnpm db:migrate    # migrations only; also db:seed, db:policies, db:generate
pnpm help:index    # reconcile the help index rows with docs/help
pnpm help:search   # print the top five help pages for a question
pnpm help:reset    # truncate both help tables and index again
pnpm stripe:listen # forward Stripe webhooks locally and write STRIPE_WEBHOOK_SECRET
pnpm test:e2e      # build, migrate and seed, then Playwright on the built apps
pnpm dev           # web, agent and document service (run db:setup first)
```

Every task also reaches one target from the root, so no `cd` and no
`--filter`: `pnpm <task>:<target>` where the target is `web`, `agent`, `collab`,
`db`, `config`, `contracts`, `capabilities` or `identity`. `dev`, `build` and
`start` exist for the three apps; `test` exists for every package
(`pnpm test:db`).

## Definition of done

- The behaviour lives in a capability with the changes it names and a tested
  authorization rule.
- A test failed first, then passed; no assertion was weakened.
- The feature is covered by an e2e test.
- Frontend changes were tested in the real app and shown to the user in
  screenshots.
- `pnpm verify` passes.
- Architecture-level decisions are recorded in `docs/architecture/`, and new
  vocabulary is added to the glossary before it appears in code.
