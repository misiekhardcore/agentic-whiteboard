# Identity and sessions

**Status:** accepted · **Date:** 2026-11-27 · **Scope:** `apps/web` and `packages/db`

v2 starts every request with a person. This record fixes the four decisions that
make that true: better-auth owns identity, the actor is resolved once from the
session, a mutation acts in the organization the session names, and pre-auth flows
are the documented exception to the capability rule.

## Context

The six-package skeleton had no notion of a person: every page read the seeded
demo workspace through a hard-coded actor, and the document routes authorized
that actor instead of a session. The browser could therefore open any workspace
row the demo organization owned, and there was no sign-in, sign-out, reset or
invitation path to change it.

The platform record fixes the ownership: L1 is `apps/web` + better-auth
([platform-layers](platform-layers.md)). The capability layer stays pure, so
identity is an app adapter whose only output is the `UserActor` the kernel
already takes.

## Decisions

### 1. A session is a row, and the cookie is only its name

better-auth's `session` table is authoritative. Signing out deletes the row, so
a copied cookie authenticates nothing; the cookie is a lookup key, not a bearer
credential. Password reset is configured with
`revokeSessionsOnPasswordReset: true`, so every other session row is deleted in
the same transaction as the new password. A tab that was open under the old
session can no longer write.

The schema lives in `packages/db` with every other metadata table; better-auth's
drizzle adapter reads it there. Tables use better-auth's model and field names,
because the adapter looks a table up by model name and a field up by camelCase
name.

### 2. `requireActor()` is the only way a request learns who acts

`apps/web/src/server/identity/actor.ts` exports one cached function. It reads
the request headers, asks better-auth for the session row, checks the named
organization against the `member` table, and returns:

```ts
{
  actor: UserActor;
  person: {
    name: string;
    email: string;
    emailVerified: boolean;
    image?: string | null;
  };
  organization: { id: string; name: string; personal: boolean };
  role: Role | null;
}
```

or `null` when signed out. A page redirects; a route handler answers 401. It
takes no arguments, so there is nothing to pass an id, organization or role in, and
`resolveSessionActor` is a pure function of the session and the membership,
tested with a fake port. `sessionMembership` resolves the live membership in one
query and returns `memberId`, `organizationId`, `role`, `organizationName` and
`personal`. The actor carries `organizationId` and `memberId`: the active shared
membership when there is one, otherwise the person's personal membership. A
signed-in person with no live membership is an invariant error, not an actor; only
a request without a session resolves to `null`.

A session that names an organization the person has left resolves to their
personal organization rather than to a tenant they can no longer reach, so a stale
cookie cannot keep a removed member inside an organization.

`apps/web/src/server/identity/routeTable.test.ts` walks every `route.ts` and
`actions.ts` under `app/` — handlers and Server Actions alike — strips comments,
and fails when a module never calls `requireActor()`. A comment that names the
gate does not satisfy it. Three modules are exempt, each as an explicit review
decision: better-auth's `/api/auth/[...all]` handler, the pre-auth actions
(`(auth)/actions.ts`), and sign-out (`(app)/actions.ts`), which deletes whatever
session the request carries and has no actor to require.

### 3. The organization is the tenant, not a parameter

A capability's `authorize` loads the workspace and passes it to `can`, which
compares `actor.organizationId` with `workspace.organizationId`. The organization comes from
the session, so a workspace URL that belongs to another organization is **not
found** — it never switches the session's organization to match the link.

The corollary is the render/submit race: a form rendered under organization A carries
no authority; when the session now says B, the workspace it names belongs to A,
`authorize` returns `null`, and the mutation is refused before the room owner is
asked to do anything. The organization is carried by the session at submit time, and
the resource is the thing that decides whether the request is in scope.

### 3a. A personal organization is a one-person organization

A person's organization has a real `organization` row and an owner `member` row. Its
id is the person's id, so every `organization_id` already written keeps its meaning,
and `owner_type` for its plan stays `person`. That membership is the actor's
`memberId` when the personal organization is active, the same as any shared
organization. The row is `personal`, and that flag keeps it out of the
organization lists, out of the one-organization cap and out of every invitation.
See [personal-organizations](personal-organizations.md).

### 4. Pre-auth flows are not capabilities

Sign-up, sign-in, reset and invitation acceptance run with no actor, so they are
plain application functions (`apps/web/src/server/identity/authentication.ts`,
`invitations.ts`) behind thin `"use server"` adapters. Everything after the
session exists is a capability. This is the one exception the capability record
allows, and it is recorded here so it is a decision rather than a drift.

### 5. Uniform refusals and explicit limits

A wrong password and an unknown address both answer **"Incorrect email or
password."** The mapping lives in `authErrorMessage` and is tested; better-auth
itself answers the same code for both, and hashes the supplied password even
when no user exists, so the answer does not arrive measurably faster for an
unknown address.

Sign-in, sign-up and reset spend a sliding-window budget per address and per IP
(`rateLimit.ts`). A refusal names the retry window, so the form fails visibly
rather than silently, and a reset request answers the same whether or not the
address exists. The IP budget keys on the **last** hop of `x-forwarded-for`, the
one the nearest proxy appended: the first entry is usually the client's own
claim, and a client that could choose its key could choose a fresh budget. A
deployment must therefore terminate at one proxy that appends or overwrites the
header; several hops behind one another bucket everyone by the nearest one.

A budget is not a counter in a process. Each budget is one Redis sorted set
whose name carries its action (`sign-in-address`, `sign-in-ip`,
`sign-up-address`, `create-organization-ip`, `resend-verification-address` and
their siblings) and its key, and `packages/db/src/rate-limit-store.ts` spends one
attempt with one Lua script: it drops the members outside the window, counts the
rest, keeps the oldest for the wait, and adds the new member. Redis runs a
script as one step, so two simultaneous attempts cannot both take the last slot,
and every web instance reads the same set, so a second instance and a rolling
deploy do not reset the budget.
`apps/web/src/server/identity/rateLimit.ts` holds the window rule and takes the
store as a port, so its test runs two limiters over one store and sees one
budget. A key expires a window after its last attempt, and Redis keeps the keys
in memory, so a restart starts every window again; the stack's `redis` service
is in `supabase/docker-compose.yml` and the app reads `REDIS_URL` like
`DATABASE_URL`.

A spend that cannot reach Redis rejects: the attempt is not spent, and the flow
answers the generic failure instead of lifting the limit. The budget fails
closed, so a Redis outage stops sign-in rather than removing the limit.

A budget key is written with an expiry, so Redis removes it a window after its
last attempt; nothing has to prune the store.

The store is the third thing the app reads from the stack, after Postgres and
object storage. Postgres was the first version of it, and it worked: a row per
attempt, spent in a transaction under an advisory lock. Redis replaces it
because a spent attempt is one command in memory instead of a write and a scan
on the database that serves every page, and because the keys need no table, no
index and no cleanup job.

### 6. The edge is optimistic; the layout is authoritative

`apps/web/proxy.ts` reads only whether a session cookie exists. It answers the
common signed-out visit with one redirect to
`/sign-in?redirectTo=<exact path and query>` and never queries the database. The
signed-in layout calls `requireActor()` for real, so a stale or forged cookie
ends at sign-in. Signed-out and signed-in pages live in separate route groups
(`(auth)` and `(app)`), so a signed-in page cannot render without an actor in
scope.

## Invitations

An invitation is a row that names one address and one role. The accept page
shows the organization, the role and the inviter before the decision. Accepting
checks the pending status, the expiry, the invited address against the session's
email — case-insensitively — and that the address is **verified**, and then lets
better-auth write the member with the invited role and mark the invitation
accepted. A replay finds no pending invitation and is refused without a write.

Verification is what makes the address the person's. Registering
`someone@example.com` does not prove anyone can read it, so an unverified session
could claim an invited seat with nothing but a leaked link. better-auth's
organization plugin is configured with
`requireEmailVerificationOnInvitation: true` as the same rule at the API, so a
direct call cannot skip the page's check, and sign-up sends the verification
link through the mail adapter. The accept page says what is missing before the
button is shown, and the refusal is a sentence, not a 500.

The schema also holds one pending invitation per organization and address
(`lower(email)`, partial on `status = 'pending'`). better-auth already refuses a
second invite for the same address; the index is what makes the rule true when
two admins invite at once.

Mail is an adapter: `sendIdentityMail` sends through the SMTP server named by
`SMTP_HOST`/`SMTP_PORT` (the local Supabase mail catcher in development), and
falls back to printing the link in development when no host is set. Production
refuses to log a reset token without a transport. Verification links, resets
and invitations leave through the same function, so a mail change touches one
file.

## Member management

An organization is managed through capabilities, not through a second policy
path: `organization.create`, `organization.read`, `member.invite`,
`member.remove` and `member.changeRole`. Their rules are cells in the one
`can(actor, action, resource)` table (`packages/capabilities/src/can.ts`), next
to the workspace actions, so a new organization operation with no rule does not
typecheck.

A role belongs to a membership, not to a person. Every organization capability
authorizes against the membership row it loads for this call, never against a
copy the session carried, so a role change is effective on the next request.
The actor names its organization and membership id; `authorize` loads the role.

The kernel stays pure because the writes leave through `OrganizationGateway`:
`apps/web/src/server/identity/organization-gateway.ts` implements it over
better-auth and `OrganizationStore`, and it is the only side that holds the
request's headers. A capability can therefore be tested with a fake gateway,
and the same fake proves the role matrix without a database.

### Creating one

The slug is `crypto.randomUUID()`, not a name-derived string: an address that
carries the organization's name leaks it into every URL and invites collisions
between two organizations called "Orbit". Better Auth writes the creator's
`member` row with the `owner` role and makes the new organization the session's
active organization; the capability wraps that call rather than repeating it. A slug
collision is retried with a fresh UUID; any other provider refusal is one
sentence.

Two gates stand before the write, both read fresh: the address must be verified,
and the person may own one organization. Memberships in organizations they do
not own do not count — Better Auth's `organizationLimit` counts every
membership, so the cap is a capability rule rather than a plugin counter.
Creation spends its own sliding-window budget under the `create-organization`
action key, per address and per IP, so it neither exhausts nor is exhausted by
sign-in and sign-up.

### The section

`/settings/organization` is the Organization section of the settings shell. With
a personal organization active it renders the create card (disabled with a resend
link when the address is unverified, replaced by the limit sentence at the cap)
and the person's organizations; with an organization active it renders members,
pending invitations and the invite form. The route is the same for both, so
creating one re-renders it for the now-active organization instead of
redirecting somewhere else.

Removing a member is what the actor resolution already promises: their session
may still name the organization, but `isMember` is false, so the next request
resolves to their personal organization and the document token path refuses their
next refresh.

## The identity token

A session belongs to the web app; the room owner and the agent service have no
session store. They verify an **identity token** instead: better-auth's `jwt`
plugin signs an Ed25519 JWT at `/api/auth/token`, publishes the public half as a
JWKS at `/api/auth/jwks`, and keeps the private half encrypted in the `jwks`
table with the auth secret.

The payload is the person (`sub`), the organization (`organizationId`, the active
organization or the person's own id), the active membership (`memberId`, read
the same way the session actor resolves it, including the personal membership)
and one expiry — 15 minutes by default. There is deliberately **no role**: a
role belongs to a membership row and can change while a token is still valid,
so a token that carried one would keep granting it. A verifier that finds a
`role` claim ignores it.

`packages/identity` is the verifier, and it is pure: it imports only the
contracts and `jose`, holds no session store, database handle or framework, and
answers `null` for an expired, foreign or malformed token rather than throwing.
Its purity test walks the package source and its dependency list, so the
boundary is a failing test rather than a convention. `issuer` and `audience`
are checked when configured, with the deployment's own origin.

## Revision 2026-12-17: the actor names its membership

The actor gained a `memberId` because every tenant, including a personal
organization, is an organization with a member row. `resolveSessionActor` reads the
active shared membership when the session names one; when the session names no
organization, names a personal organization, or names a shared membership that
is no longer live, it reads the person's personal membership.

The identity token carries the same `memberId` claim and `actorFromClaims`
requires it, matching the actor shape a session produces. Thread capabilities
authorize on `memberId`, and the agent run row stores only the requester's
membership so the agent actor and approval actor carry it too. The glossary now
says the actor names a membership, and [chat-threads](chat-threads.md) records
the thread ownership change.

## Revision 2026-12-17: organization naming

The tenant scope is named `organization` everywhere: `organizationId` in
types, `organization_id` in the schema, and `organization` in copy. Better
Auth's `account` table and `accountId` column remain only for provider sign-in
rows. The session resolves through one `sessionMembership` query, agent runs
belong to `member_id` alone, and billing resolves its context from `memberId`.
See [organization-naming](organization-naming.md).

## Not in this slice

- The organization switcher in the header and per-role navigation. This slice
  produces the sections; #95 builds the switcher that lists the same memberships.
- A real mail transport.
- The agent's message path does not exist in v2 yet. When it lands, it posts
  through `requireActor()` like every other route; the route-table test will
  fail if it does not.
