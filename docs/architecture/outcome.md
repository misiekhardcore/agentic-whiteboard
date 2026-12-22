# One outcome shape for ok and refused results

Status: accepted
Date: 2026-12-20

## Context

Several packages answered "did it work, and if not why" in their own shape:

- A capability result is `{ ok: true, ...payload }` or `{ ok: false, code, error, hint?, fieldErrors? }`.
- A room lease claim is `{ ok: true }` or `{ ok: false, holder }`, because its refusal carries the current holder instead of a code or an error. `RoomLeaseStore.renew` returned a plain boolean.
- An agent tool result was `{ ok: boolean, output: unknown }`, so `ok` was not a discriminant and the payload was opaque.
- `@v2/http` answers with an HTTP status and an `{ error, code }` body.

The same idea had four spellings, and callers could not narrow or pass them along in one way.

## Decision

`packages/contracts` owns one generic outcome type (`packages/contracts/src/outcome.ts`):

```ts
type Outcome<Output = Record<string, unknown>, Detail = Record<string, unknown>> =
  | ({ ok: true } & Output)
  | ({ ok: false } & Detail);
```

`ok` is the discriminant. The success branch carries the payload; the refusal branch carries whatever data that refusal needs, without forcing every refusal to invent a code or an error string.

| Call site | Uses |
| --- | --- |
| Capability `Result<Output>` | `Outcome<Output, RefusalDetail>`, so every capability refusal keeps `code`, `error`, `hint` and `fieldErrors`. |
| `LeaseClaim` | `Outcome<Record<string, unknown>, { holder: string | null }>`. |
| `RoomLeaseStore.renew` | `Outcome` with no extra refusal data, replacing the boolean. |
| `ToolResult` | `Outcome<{ output: unknown }, { output: unknown }>`, so `ok` is a discriminant and the output stays on both branches. |
| Other ok/refused decisions in `packages/capabilities`, `apps/collab` and `apps/agent` | `Outcome` or `Result` directly, including seat decisions, chat fork results, token decisions, authority verdicts and settled turns. |

`Success<Output>` is now `Extract<Outcome<Output>, { ok: true }>`, so the success branch has one definition. `Refusal` stays the named refusal branch (`{ ok: false } & RefusalDetail`) because capability code uses it directly.

## What stays different

- **HTTP responses.** `@v2/http` and the service routes keep the HTTP status code and the `{ error, code }` body. The status is the discriminant, a `204` has no body, and clients already read that wire shape. Wrapping every response body in `{ ok: true }` would change every route for no gain on the server. The browser-safe client's `parseHttpError` turns that wire shape into an `Outcome` refusal branch ([http-surface](http-surface.md)).
- **Room owner failures.** `RoomOwnerError` stays an exception because it crosses the `RoomOwnerPort` boundary and is mapped to an outcome refusal or an HTTP status at the edge.
- **Agent prepare and approval checks.** `PrepareOutcome` (`kind: "ready" | "refused"`) and `ApprovalAvailability` (`available: true | false`) in `apps/agent/src/agent/tools.ts` are local control-flow answers, not ok/refused results. They keep their own discriminants.
- **Web action form results.** `apps/web` server action results carry form-facing notices and field errors. They are outside this change and keep their existing shape.

## Banned placeholder types

`object` and `Record<never, never>` hide the shape a value has. The shared ESLint preset rejects both through the local `v2/no-object-type` and `v2/no-never-record` rules. Name the real shape, use `unknown` before narrowing, or use `Record<string, unknown>` for a keyed bag.

## Consequences

- A caller checks `if (!outcome.ok)` and narrows the refusal data the same way everywhere.
- A new result shape adds no new vocabulary: it chooses `Outcome` and names its payload and refusal detail.
- Capability refusals still always carry `code` and `error`, because `RefusalDetail` supplies them.
