# Toast, form error or banner

Status: accepted
Date: 2027-01-01

## Context

Issue #218 asked where the interface tells a person that an action succeeded or
failed. The app had form state with `notice` and `error`, inline refusal cards,
and a document status line. It had no toast provider.

#84 owns the notification bell. A bell row is a record the person returns to,
not an event. The word `notification` stays there and is not used for transient
feedback.

Chat errors and approval messages stay inside the thread. They belong to the
conversation the person is reading.

## Decision

Use three forms of message. Pick the form from the condition, not from the surface.

| Form | Use when | Lifetime |
| --- | --- | --- |
| form error | An error belongs to a form or one of its fields | Inline under the field or the form. Never auto-dismisses. |
| banner | A condition is still true after a reload, or blocks the page until the person acts | Until the condition changes. |
| toast | A one-time event happened, including a success or a background refusal | Success closes after 4 seconds; error waits for dismissal. |

`notification` stays the name for #84's bell rows. Do not use it for a toast.

## Wiring

- Add `sonner` 2.0.8 to `apps/web`.
- Import `Toaster` and `toast` from `@konopskidev/ui/components/sonner`. The kit wrapper follows the page tokens and `.dark`; it does not read `ThemeProvider`.
- Mount `<Toaster />` once in `apps/web/app/layout.tsx`.
- Keep `Providers` in the route layouts that need it. Moving it to the root would drop the saved theme for the signed-in layout or force session reads on public pages.
- The Toaster renders a region named `Notifications`.

## Form state

`apps/web/src/ui/forms/formState.ts` owns one shape:

```ts
type FormState<T> = {
  error: string | null;
  fieldErrors: Record<string, string>;
  values: T;
};
```

Remove `notice`; a successful action uses a toast. Server actions copy `fieldErrors`
from the capability refusal (`packages/contracts/src/capability.ts`) into
`FormState.fieldErrors`. A field error is shown under its field and linked with
`aria-describedby`. A form-level error is shown in one `role="alert"` inside the
form.

Name a field message once: `refusal(code, fieldErrors)` in `@v2/capabilities`
derives its general `error` from the field messages for callers that have no
fields, such as the agent. A refusal with `fieldErrors` becomes field errors in
the form state and leaves `error` empty. A refusal without `fieldErrors` becomes
the form-level `error`. Do not copy one message into both.

## Accessibility and lifetime

- Success toast: polite, closes after 4 seconds.
- Error toast: assertive, stays until dismissed.
- Hover or focus pauses the close timer.
- Escape and the close button dismiss a toast.
- Form errors and banners never auto-dismiss.
- Field errors use the field's accessible description; a form-level error uses an alert inside the form.

## One toast per target

Pass one `id` per action and target, for example `member-remove:<memberId>`.
Sonner updates the existing toast for the same `id`, so a repeated event does not
stack copies.

Toast copy names its subject. Keep current text where it already names the
subject. For generic text such as "Member removed.", add the target, for example
"Removed ada@example.com." Tests read the new text.

## Document save

The document bar keeps `Saving…` and `Saved · rev-N`. Automatic saves do not
raise a toast. An explicit save shows one success toast after the commit lands.
A refused save shows one error toast; the bar does not repeat the refusal. Chat
errors and approval-unavailable messages stay inline.

## Tests

- Toast: `page.getByRole("region", { name: /Notifications/i }).getByText(message)`.
- Field error: `expect(page.getByLabel(label)).toHaveAccessibleDescription(message)`.
- Form error: `form.getByRole("alert")`.

## Follow-up slices

Work is split into four vertical slices, each with visible UI and tests:

1. Auth and invite: wiring, root Toaster, shared `FormState`, auth and invite forms.
2. Organization and settings: member, role, organization, verification and profile forms.
3. Workspace, share and billing: create workspace, share links, billing actions and board refusals.
4. Document save: explicit save and refused save feedback.

Slice 1 creates the shared pieces. Slices 2–4 can then run in parallel.

## Consequences

- A message with no persisted state uses a toast; a condition that survives reload uses a banner.
- A failed form never disappears on a timer.
- The root layout has one `Toaster`; route layouts keep `Providers`.
- The bell keeps `notification`, and the vocabulary keeps one word for one meaning.
- See [Ubiquitous Language](../ubiquitous-language.md) and [App Shell](app-shell.md).
