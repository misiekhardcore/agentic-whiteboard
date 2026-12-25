# Testing

Status: accepted
Date: 2026-12-19

The repository tests at five layers. Each behaviour is asserted at the lowest
layer that can see it, so a slow layer never re-proves what a fast one already
proves.

| Layer            | What it tests                                                                 | Runner and name                                        | Services            |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------- |
| Static check     | Format, lint, types and the workspace rules                                   | Prettier, ESLint, `tsc`, Vitest boundary suites        | none                |
| Unit test        | One module or package in memory                                               | Vitest, `*.test.ts`                                    | none                |
| Integration test | A package against real Postgres or Redis, or a started process without a browser | Vitest, `*.spec.ts`                                 | the service it needs |
| End-to-end test  | A person's flow through the built web app, the built collab service, the agent stub and the full stack. The real-agent flows run the agent against a fake model provider | Playwright, `apps/web/e2e/*.spec.ts` | full compose stack  |
| Stack smoke      | The gateway serves REST, Storage, Realtime and the policies                   | `pnpm stack:check`                                     | full compose stack  |

## Where a new test belongs

A test that needs no service is a unit test. A test that starts a process or
opens a real connection is an integration test. A test that drives a browser is
an end-to-end test.

The seam is the public boundary the test observes: the exported function, the
capability through `invoke`, the route handler, the built page. A test never
reaches inside a module, mocks an internal collaborator, or re-reads Postgres to
confirm what a public answer already states.

## Names and scripts

- Unit files are `*.test.ts`. Service-backed files are `*.spec.ts`.
- Every package has `test:unit`, which runs `vitest run` and needs no service.
- A package with a `*.spec.ts` file also has `test:int`, which runs
  `vitest run --config vitest.int.config.mts`. Only `@v2/db` has one.
- A package's `test` runs `test:unit` and, when it has one, `test:int`.
- Root `test` runs every package's `test`; root `test:unit` runs every
  `test:unit`; root `test:int` runs every package that defines `test:int`.
- Root `verify` runs `format:check`, `lint`, `typecheck`, `test:unit` and
  `build`, so it needs no Postgres, Redis or Chromium.
- `pnpm db:up --services db,redis` starts only the data services. It writes
  `DATABASE_URL` and `REDIS_URL` into the app environment file and skips the
  gateway and Realtime checks.

## Database integration suite

`packages/db/src/test-support/database.ts` connects to real Postgres through
`DATABASE_URL`. It hashes the migration contents, builds one template database
per run once, and clones it per test with `CREATE DATABASE … TEMPLATE`. The
migration tests get an empty database from `testClient()` and apply the files
themselves with `migrateTestDatabase(client)`. A missing `DATABASE_URL` fails
the test with a message that names the variable and `pnpm db:up`. The suite runs
with `fileParallelism` left on.

## Boundary suites

Each rule runs in the package it tests, through the shared file-walking helper
`@v2/config/workspace`.

| Rule                                                        | Home                                              |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Shared TypeScript base, ESLint and Vitest presets            | `packages/config/test/tooling-boundaries.test.ts` |
| No frameworks, apps or database clients in the kernel        | `packages/capabilities/test/kernel-boundaries.test.ts` |
| No runtime dependencies in the contracts package             | `packages/contracts/test/runtime-dependencies.test.ts` |
| Database clients, DDL and document body store placement      | `packages/db/test/database-boundaries.test.ts`    |
| Model providers, the checkpointer pool and retired stores    | `apps/agent/test/agent-boundaries.test.ts`        |

The config package keeps its own checks — scripts, compose, environment,
comments and re-exports — because those test the config itself.

## Coverage

Every package runs Vitest with the V8 coverage provider and writes `text` and
`lcov` reports. Each package sets line, function, branch and statement
thresholds at the measured baseline rounded down to the nearest whole percent,
and a threshold is not lowered without a note in the pull request.

## CI

| Job           | Services                 | Steps                                                                                         | Timeout |
| ------------- | ------------------------ | --------------------------------------------------------------------------------------------- | ------- |
| `static`      | none                     | install, `format:check`, `lint`, `typecheck`                                                   | 10 min  |
| `build`       | none                     | install, `build`                                                                               | 15 min  |
| `unit`        | none                     | install, then a package matrix runs `test:coverage` for every package except `@v2/db`          | 15 min  |
| `integration` | compose `db` and `redis` | install, `db:up --services db,redis`, `pnpm --filter @v2/db test:coverage`, upload coverage     | 20 min  |
| `e2e`         | full compose stack       | install, `db:up`, `db:setup`, `media:bucket`, `stack:check`, Chromium, `build`, `test:e2e`, `test:e2e:agent` | 30 min  |

No job repeats `db:up`, `db:setup` or the Chromium install, and the static job
does not wait for tests or the build.

## Measured wall time

`pnpm test` end to end, before this restructure, on the machine that wrote the
ticket: 129.2 s, of which `packages/db` was 111.4 s.

After the restructure, measured on the same class of machine: `pnpm test:unit`
takes 30.0 s, `pnpm test` takes 48.2 s, and the database integration suite alone
takes 18.3 s for 162 tests. The database suite builds one migrated template per
run and clones it per test, so it no longer holds the critical path.
