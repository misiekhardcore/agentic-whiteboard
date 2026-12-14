# Profile and account settings

Status: accepted
Date: 2026-12-13

The person and the account are editable, and each edit is a capability whose
`can()` rule holds the answer. `profile.update` and `preferences.update` change
the person behind the call; `organization.update` changes the shared account,
where the owner renames it and an owner or admin changes its picture. The
account address stays a UUID minted at creation, and a request that names it is
refused rather than ignored.

## Human-only capabilities

A person's profile, preferences, password and sessions are not the agent's to
hold. Each capability returns `AGENT_CALL` from `authorize` and
`refusal("forbidden", AGENT_ANSWERS[name])` from `run`, so the model relays a
markdown answer and performs no write. The profile and organization capabilities
project into the tool block because the model must be able to call them to get
the answer. Each one describes the whole operation, and nothing measures the
block: the guard that capped its size is gone, because a per-call character
count cannot see whether the prompt still fits.

## The picture belongs to the person

`media` stores one image for a workspace and its rule needs `workspace.write`. A
person's picture is not a workspace file, so `profile.update` stores it on
`user.image` as a small data URL, valid only for the image types the media
allow-list names and capped at 512 KB. Nothing else reads that column. A shared
organization's logo uses the same encoding on `organization.logo`, and only an
owner or admin writes it.

## The theme is mirrored in a cookie

The account row is the source of truth for the theme. Storing it only there
flashes the default until hydration, so the chosen theme is mirrored in a
`theme` cookie. The root layout reads the cookie, puts `.dark` on `<html>` when
the stored choice is dark, and an inline script resolves `system` from the
operating system before first paint. Signing in and saving preferences refresh
the cookie from the account row; `/dashboard/settings` is where it changes. The
sign-in action writes that cookie from the row it just signed in, not from the
request that still carries the previous browser's cookie: the new session exists
only in the response, so a request-scoped lookup would find nothing.

## The account switcher is the shell's

`account.list` returns every account the person belongs to with their role and
marks the active one. The header renders that one list, and switching writes the
session's active organization so the next navigation re-scopes the product. The
session keeps the last account used, so reopening the product returns to it.

## A password change keeps this browser

Ending the other sessions is `revoke-other-sessions`, not `changePassword`'s own
`revokeOtherSessions` flag. That flag deletes every session and mints a new one,
which the browser only learns after the response; the action's re-render then
reads the retired cookie and bounces through sign-in. Changing the password
first and revoking the others after leaves this session's token valid, so the
notice appears where the person is standing.
