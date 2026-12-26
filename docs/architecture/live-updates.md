# Telling the interface what changed

Status: accepted
Date: 2026-11-18

## Context

Every mutation on a page ended in `revalidatePath`. A capability declared the
route paths it affected in `invalidates`, and `action()` revalidated them after a
successful call. That worked for one case — a form submitted in a server action,
whose response already re-renders the page — and failed the rest.

- An agent tool call revalidated nothing. The dashboard compensated with an
  unconditional `router.refresh()` after every turn (`components/Composer`), so a
  workspace created by the agent appeared, and a turn that changed nothing also
  re-read the page.
- A background job had no way to signal anything. Naming a conversation after
  its first prompt is exactly such a job: it writes a title while the person is
  looking at the page that shows it.
- A second tab, or a second member of an organization, never learned anything.
- On an already-dynamic page a path revalidation is only a hint to the current
  request's client router; it is not a delivery mechanism.

The path was also the wrong word. A capability does not change a route; it
changes datasets a page happens to show. Route paths made the kernel know the
site map, and made every new page a change to the capabilities it reads.

## Decisions

| Area        | Decision                                                                                                                                                                                | Why                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vocabulary  | A capability declares `changes(output): Change[]`: a `key` from `CHANGE_KEYS` or a per-resource `workspace:<id>`, plus a `scope` of `person` or `organization`                               | Datasets, not routes. `person` means the caller; `organization` means the active organization, which is the person themselves when it is personal.                                         |
| Publication | `invoke` publishes after a successful call without waiting for it; `action` only re-reads the caller's own route                                                                        | One place, so a human action and an agent tool are delivered the same way. A refusal publishes nothing, and a slow gateway never delays a tool result.                           |
| Transport   | Supabase Realtime private broadcast on `app:user:<id>` and `app:org:<id>`                                                                                                               | The stack is already here, the topics are per-person and per-organization, and the payload is a hint rather than data.                                                           |
| Payload     | The keys that changed and a timestamp, never rows                                                                                                                                       | The browser re-renders the route, which reads the database again. A broadcast can therefore never disagree with the truth, only be late.                                         |
| Delivery    | At most once, best effort, 2 s timeout, logged and swallowed                                                                                                                            | Freshness is the only thing at stake. A failed broadcast must never fail the write that already committed.                                                                       |
| Document commits | The room owner writes the snapshot, the audit rows and an outbox row in one transaction; a commit that changes nothing, or is refused, writes none | A document commit does not pass through `invoke`, so the room owner owns the announcement. The outbox is unique on `(surface, transaction_id)`, which makes a replay publish nothing new. |
| Dispatcher  | `apps/collab` polls pending outbox rows and posts the private broadcast; a failed delivery stays pending and is retried, a sent or skipped row is acknowledged                                         | A crash after commit leaves a pending row instead of a lost announcement. Without a Realtime target the dispatcher acknowledges the row and logs once, so the queue cannot grow forever. |
| Same tab    | `action()` calls `refresh()` from `next/cache` after a successful call that declared changes; the prompt route announces its keys in `x-data-change-keys` and the composer applies them | The browser that acted already has a request in flight, so it does not wait for a socket. `refresh()` needs no path, which is what keeps the kernel from knowing the site map.   |
| Client      | `ChangesProvider` routes keys to the components that named them (`RefreshOnChanges`, `useDataChanges`); `useChangeChannels` owns the socket                                             | One component per job: the registry is page knowledge, the socket is transport. The default reaction is `router.refresh()`, so there is no second client-side copy of the data.  |
| Sign-in gate | The socket follows whether a session exists, not the pathname. `(app)/layout.tsx` mounts `ChangesSurface enabled`; pages outside it, such as `/invite/[id]`, enable it only when `session !== null` | Every signed-in page receives changes, including the dashboard and settings. A signed-out page opens no socket, so it never asks the token route for a 401. |
| Lifecycle   | The token is renewed every 25 minutes, a failed join is retried three times, and each channel tracks its own first join                                                                 | A token and a membership both expire while a socket stays open, and one topic recovering must not refresh for the other topic's initial subscription.                            |
| Fallback    | `window.focus`, a confirmed join and a re-subscribe all refresh the route                                                                                                                | A socket reconnects, a laptop sleeps, a tab is backgrounded, and a write can commit between the server render and the subscribe. Re-reading on those edges is what makes a missed event cost freshness instead of correctness. |
| Security    | Private channels, `realtime.messages` RLS, a token minted per session                                                                                                                   | Realtime verifies the token and asks Postgres which topics the socket may read. The browser is told the topics; it never chooses them.                                           |

### Why the token is minted here

There is no GoTrue in this stack, so nothing issues a Realtime-compatible JWT.
The route handler `GET /api/realtime/token` reads the session, and signs an
ES256 token with the stack's EC private key (`SUPABASE_JWT_PRIVATE_KEY`) carrying
Better Auth's user id as `sub` and `role: authenticated`. It returns the stack's
URL, its publishable key, the token and the two topics this session may join —
derived from the session, never from the request body.

Realtime then asks `realtime.messages` whether the socket may subscribe. The
policy in `supabase/utils/realtime-rls.sql` allows `SELECT` on a user
topic whose id is the token's `sub`, and on an organization topic whose id the
person is a member of:

```sql
USING (
  extension = 'broadcast'
  AND (
    realtime.topic() = 'app:user:' || (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
    OR (realtime.topic() LIKE 'app:org:%' AND app_private.is_org_member(…))
  )
)
```

No `INSERT` policy exists, so a browser cannot publish. The server broadcasts
with the `sb_secret_…` key: the gateway translates it into an ES256
`service_role` token, which Realtime verifies against the tenant's JWKS like any
other token and which bypasses RLS.

Membership is evaluated when a channel is joined, not on every message. Removing
someone from an organization therefore leaves their already-open socket able to
read its keys until the token expires or the socket reconnects — at most the
token's lifetime, which is why the browser renews it rather than holding one for
the session. Nothing in the payload is more than a list of key names, and every
reaction re-reads through the app's own authorization.

### Why an unconfigured stack is not an error

A deployment without Realtime publishes nothing and warns once. The capability
publisher skips the broadcast; the document dispatcher acknowledges its outbox
rows as skipped, so the queue stays bounded. Every page still renders from the
database on navigation, and focus still refreshes it: the app is honest without
a socket, rather than a stream of failed requests. That is also why the main e2e
suite runs without the stack.

There is no stand-in sink. The one end-to-end suite runs against the real
gateway and the real policies, because a sink cannot prove delivery and a
second publication suite repeated what the kernel's unit tests already assert.

`e2e/realtime.spec.ts` joins the private channel with a real socket, asserts the
token route answered instead of `204`, and requires a second tab that never
gained focus to re-read the page from the broadcast alone — once on the personal
topic and once on an organization topic, where the change is asserted to arrive
on `app:org:<id>` so members who did not act are included. The same spec mints a
token for a person outside the organization and requires their join of that
topic to be refused, with a member's join as the control. The `e2e` CI job
starts the stack with `scripts/db-up.ts` and runs Playwright against the built
apps, so the token route, both branches of the policy, the channel names and the
publish are all covered by one check.

## Flow

1. A capability returns `{ ok: true, … }`. `invoke` maps `changes(output)` into
   `Change` values with the caller as the actor.
2. `changesByTopic` picks a topic per scope: a person change always goes to the
   person; an organization change goes to the organization when one is active and to
   the person's own topic otherwise. Keys are deduplicated per topic.
3. `broadcastChanges` posts one batch to `/realtime/v1/api/broadcast` through the
   gateway, privately, with a 2 s abort.
4. Realtime checks the topic policy and delivers to every socket subscribed.
5. `ChangesProvider` dispatches the keys to the handlers registered for them; a
   handler is `router.refresh()` unless a component supplied its own.

Steps 1 and 2 live in the kernel and the contracts: `invoke` calls
`changesByTopic` with the actor, then hands the batches to the context's
`publishChanges` port. The app's port schedules the broadcast with `after()`, so
the write has already committed before the gateway is asked; a context built
outside a request (a seed, a migration, a test harness) has no scheduler, logs
once and still succeeds. A read declares no change, so a page render publishes
nothing.

The billing webhook does not pass through `invoke`. When `applyBillingEvent`
grants a plan it hands a `credits` change for the billing owner to the same
publisher port: the person's topic for a personal owner and the organization's
topic for an organization. Both the header's plan and meter and the chat
budget read the key again, so an upgrade reaches every open tab.

A document commit takes the outbox path instead. `saveWithChanges` stores the
snapshot, the audit rows and a `change_outbox` row in one transaction. The row
names the surface (`DOC`), the commit's `transaction_id`, one topic from
`topicForChange` (`workspace:<id>` on the organization scope) and the change
keys; it never stores content. A person's debounced or explicit commit gets a
new transaction id, and an apply uses its idempotency key, so a replay inserts
nothing. The dispatcher in `apps/collab` drains pending rows after each commit
and on a timer, posts the same `{ keys, at }` private message as the capability
publisher, and acknowledges each row after the gateway accepts it. A failed
delivery stays pending for the next poll.

The port's contract: it returns instead of throwing. `invoke` does not trust that,
because a second implementation would otherwise fail silently — a publisher that
throws is logged once per committed write, with a `[changes]` prefix and no
change keys or payloads, and the write stays successful. Delivery is freshness,
never correctness, so a failed publish must not turn a committed write into a
refusal.

The tab that made the request does not depend on step 4. A server action's
response refreshes its own route, and a prompt's response carries the same keys
so the composer can apply them to the open page. A deployment without Realtime
still shows a person their own writes at once; only other tabs wait for focus.

## Consequences

- A change reaches a page that never made a request: another tab, another
  member's screen, an agent turn, a background job.
- The kernel no longer imports `next/cache`, and a new page needs no change to
  the capabilities it reads — only the keys it shows.
- The dashboard's blanket `router.refresh()` after a turn is gone; the turn
  declares `conversations` and `organization` (`lib/ai/thread/turn/turnChanges.ts`)
  and publishes them before the model is asked, so a new conversation's pill and
  the usage meter are right while the answer is still streaming.
- A missed event costs freshness only until the next focus, navigation or
  confirmed join: the first join re-reads the route, so a write that committed
  between the server render and the subscription is not lost. That is the
  accepted cost of not keeping a client copy of server data.
- Operating the stack now includes Realtime: the container, its two secrets in
  `supabase/.env`, the gateway routes, and `realtime-rls.sql` re-applied
  after a database reset.
- Delivery is checked separately from the publication: the default suite cannot
  fail when the socket stops working, so `pnpm test:e2e` and its CI job
  exist for that half.

## Deferred

- Presence and "who is here" on a workspace, which uses the same service.
- Per-row payloads, which would make the browser able to patch instead of
  re-read; they would also make a stale message able to show stale data.
- Publishing from the browser for optimistic UI.

## Client read standard

Client-fetched reads use `useLiveData(keys, fetcher, deps)` in
`ChangesProvider`. It owns the fetch, request ordering and the change
subscription. A component that only needs to react to a change (no fetched
value) uses `useDataChanges(keys, handler)` instead of `useLiveData` with a
fetcher that returns `null`. Server-rendered views use `RefreshOnChanges`.
Components do not call `router.refresh()` after a mutation; they announce keys
with `useChangesDispatch()`.

The billing upgrade form announces `credits` at staggered delays
(`REFRESH_DELAYS_MS`) because the Stripe webhook grants the plan
asynchronously: there is no client signal for webhook completion, and the
paying tab's own broadcast is suppressed (`broadcast: { self: false }`), so
the local announcements re-read the budget until the webhook lands. Other tabs
update from the webhook's broadcast on the person or organization topic.

`apps/web/src/ui/changes/change-key-registry.ts` records which view reads
which key.
