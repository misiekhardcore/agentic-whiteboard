# One shared HTTP surface for services and their clients

Status: accepted · Date: 2026-12-22

## Context

The agent service and the web app each built their own HTTP edge. The agent had
a Hono app with local service authentication, local validation and its own
error handler. Web routes picked `404` or `403` from a refusal with ad hoc
conditionals, and a local `statusOf` table repeated the refusal vocabulary.
Every new refusal code or client call had to remember those copies.

The package already provided low-level helpers (`readJson`, `sendJson`,
`authorizeServiceRequest`, room error helpers). It did not provide a shared app
factory or a browser-safe typed client.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| Entry points | `@v2/http/app` is server-only. `@v2/http/client` is browser-safe. The root `@v2/http` keeps its old helpers and exports no app instance or `AppType`. | Services and browser code import only what they may run. Old callers move without a flag day. |
| App | `createApp()` returns one strict Hono app with JSON error handlers, a JSON `notFound` answer and a `no-store` response header. | Every service starts with the same error shape and cache rule. |
| Service auth | `serviceAuth({ secret })` is the one middleware over `authorizeServiceRequest`; the secret can be a value or a function read per request. An invalid or missing bearer answers `401` with `{ error: "Unauthorized." }`. | Route modules never re-implement service authentication, and a service can resolve its secret lazily. |
| Validation | `zValidator(target, schema)` wraps `@hono/zod-validator` and answers `400` with `{ error }` from the first Zod issue, or a fallback message. | One malformed-input shape across services. |
| Refusals | One `REFUSAL_STATUS` table maps every `RefusalCode` to a status. `refusalHttp(refusal)` returns `{ status, body: { code, error } }`; `refusalError(refusal)` returns an `Error` for server actions. | Routes and actions do not choose `404`, `403` or another status themselves. A code is added in one table and its test table once. |
| Typed errors | `HttpErrorResponses` maps each error status to `{ json: HttpErrorBody }`, where `HttpErrorBody` is `{ error: string; code?: string }`. It composes with `ApplyGlobalResponse`. | The wire error shape is named where route clients read it. |
| Client | `createClient<AppType>(baseUrl, options)` wraps `hc` from `hono/client`. Browser calls default to `credentials: "include"`; server calls can pass a bearer string or function. An optional `timeoutMs` aborts through `AbortSignal` and combines with a caller's signal. | Browser auth uses cookies, service calls use one bearer option, and slow calls have one timeout mechanism. |
| Client errors | `parseHttpError(response)` returns the `Outcome` refusal branch with `status`, `error` and optional `code`, falling back to `"The request failed."`. | Clients read the same wire shape as an `Outcome` from #232. |
| Browser boundary | The client entry imports only `hono/client` at runtime. A bundle test builds it for the browser with esbuild and rejects Node modules, server files and auth helpers. | The client cannot accidentally pull Node or server code into a page bundle. |

## Consequences

- Web routes map capability and service refusals through `refusalHttp`; route
  files contain no literal `404` or `403` status choice. The old local
  `refusal-status.ts` module is deleted.
- The agent service is built by `createApp()`, uses `serviceAuth` for its root
  middleware and shared `zValidator` in its route apps. Its local validator
  module is deleted while its route apps, schemas and `AgentAppType` stay the
  same.
- A new refusal code needs the status table entry and the route test table
  entry; it does not need a route branch.
- `@v2/http` remains the home of low-level helpers until their callers move.
