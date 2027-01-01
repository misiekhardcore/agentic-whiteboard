# Profile and organization settings

Status: accepted
Date: 2026-12-13

The person and the organization are editable, and each edit is a capability whose
`can()` rule holds the answer. `profile_update` and `preferences_update` change
the person behind the call; `organization_update` changes the shared organization,
where the owner renames it and an owner or admin changes its picture. The
organization address stays a UUID minted at creation, and a request that names it is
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

## A picture is an uploaded image

`media` stores one image for a workspace and its rule needs `workspace_write`, so
a picture is not a workspace file. `profile_update` and `organization_update`
put the bytes in the same media storage through `storeImage` and keep the address
it answers, `/api/media/<id>`, on `user.image` or `organization.logo`. The types
are the media allow-list and the cap is 512 KB. `/api/media/[id]` reads the row
back: `can()` lets the organization read it and lets the uploader read their own
picture in every organization, so a personal picture still shows after the organization
switcher moves the session to an organization. Replacing or removing a picture
deletes the row and the object it named. A social sign-in leaves an outside URL
in the same column, and `removeImage` leaves that URL alone.

## The theme crosses devices through the person's settings row

The `user_settings` row records the theme beside the person's other preferences,
and the signed-in area mounts `Providers` in `app/(app)/layout.tsx` with
`defaultTheme` set to the stored value, so a browser that never chose a theme
paints in the person's choice. `next-themes` runs its own inline script, so
`<html>` carries `.dark` before any component hydrates, and a value already in
`localStorage` wins over the default. The preferences form holds the theme, time zone,
read-aloud switch and voice in one form with one Save preferences button; they
are one `Preferences` value on the profile and save together through one
`preferences_update` capability and one `updatePreferences` writer. The theme
select is a plain form field; the save writes the value to the settings row and
the form calls `setTheme` when the saved value changes, so the page switches
without a reload. The other areas mount the same provider without a
stored theme, and the app keeps no `theme` cookie.

## The organization menu holds the organizations, settings and sign out

`organization_list` returns every organization the person belongs to with their role and
marks the active one. The header has one menu, opened from the avatar and the
person's name: it shows the person, then that list, then Settings and Sign out.
Switching writes the session's active organization so the next navigation
re-scopes the product, and the session keeps the last organization used, so reopening
the product returns to it. A single menu avoids two controls that both answer
"which organization am I in?".

## A person who signed in with a provider has no password

Better Auth's `account` table stores one row per way a person signs in, and a
password lives on a `credential` row. A person who joined with Google or GitHub has no such row,
so `person.changePassword` has nothing to compare the current password with.
`ProfileStore.hasPassword` answers that question, the gateway turns a missing
credential row into `"no-password"`, and the capability refuses with `conflict`
when a caller asks anyway. `profile_read` returns `hasPassword` as part of the
profile, so the settings page shows the change form only to the person who has
one. Everyone else reads a sentence that sends them to Forgot password, which
mints the credential row, and keeps the Sign out everywhere button beside it.

The picture column holds an address, either the provider's URL that sign-in wrote
or the `/api/media/<id>` an upload wrote. A person may replace the provider
picture, and `removeImage` deletes storage only for the addresses this app minted.
Better Auth updates the row from the provider profile only on a link and when
`updateUserInfoOnLink` is set, which it is not, so a chosen picture survives the
next sign-in.

## A password change keeps this browser

Ending the other sessions is `revoke-other-sessions`, not `changePassword`'s own
`revokeOtherSessions` flag. That flag deletes every session and mints a new one,
which the browser only learns after the response; the action's re-render then
reads the retired cookie and bounces through sign-in. Changing the password
first and revoking the others after leaves this session's token valid, so the
notice appears where the person is standing.
