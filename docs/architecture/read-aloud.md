# Read agent replies aloud

Status: accepted
Date: 2026-11-15

## Context

The dashboard thread streams the agent's answer, but a person listening rather
than reading had no option: the browser's speech synthesis was unused, and the
composer only had voice **input** ([voice-input](voice-input.md)). Reading a
reply aloud from start to finish would be simple; reading it _as it streams_ is
not, because the text arrives in token-sized pieces. Handing each piece to the
synthesizer produces stuttering and repeated half-words, and waiting for the
whole answer throws away the point of streaming.

The feature also has to respect the context layout from
[module-boundaries](module-boundaries.md): the speaker rule is a client-safe
thread presenter (`lib/ai/thread`), while the stored preference belongs to the
`userSettings` row, which the `identity` context owns. A context may not query
another context's schema, so the AI thread reads no preference and identity
exposes the read and the mutation.

## Decisions

| Area              | Decision                                                                                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Synthesis         | The browser's `speechSynthesis`, on the client                                                     | No audio, key or server route is involved; the reply is already in the browser. Nothing to store and no new failure surface in the API.                                                                                                                                                                                                                                                                                                                       |
| Boundary rule     | Whole sentences and whole lines, from `pendingSpeech`                                              | A sentence terminator followed by whitespace is safe; a newline covers headings, lists and table rows and can never fall inside a word. A slow stream waits instead of being fragmented, unlike a token/timer buffer.                                                                                                                                                                                                                                         |
| Not a boundary    | Terminators without trailing whitespace, decimals, common abbreviations and initials               | "3.14", "e.g." and "Dr. Smith" must stay in one utterance. A wrong boundary that merges two sentences is the lesser defect, so the abbreviation list stays short and explicit. Spoken text expands each abbreviation through its pronunciation and keeps the sentence terminator.                                                                                                                                                                                 |
| What is spoken    | Assistant prose as it streams, plus any message on request                                  | The person's prompt, the agent's reasoning and its tool calls are not read automatically. Reasoning is the model's working and is already hidden in the thread; a message's own speaker can still read it.                                                                                                                                                                                                                                                      |
| Markdown          | Stripped to words; fenced code skipped whole                                                       | Hearing "asterisk asterisk" or "h t t p s colon slash slash" is noise. Code is not prose; a heading, list item or link keeps its text and loses its syntax.                                                                                                                                                                                                                                                                                                   |
| Emoji             | Removed from the spoken text, never named                                                          | A reply's "🎉" is decoration. Reading "party popper" says a word the reply never contained, and some synthesizers only pause around it, so the whole sequence goes — keycaps, flags, skin tones and joined people included, not just the base pictograph.                                                                                                                                                                                                     |
| Tables            | The separator row is skipped; every cell keeps its words                                           | `\| --- \| --- \|` is table syntax, not content, and hearing "dash dash dash" between rows is noise. The heading row still names the columns, which is what a listener needs.                                                                                                                                                                                                                                                                                 |
| Replaying         | The message actions' speaker on every message, independent of the preference                        | The preference decides what is read as it arrives; the card's speaker decides what is read now, so a thread heard before the preference was on can still be listened to. Asking for one message takes over the queue from whatever is being read, and pressing it again while that message is being read stops it rather than starting it over; `MessageActions` receives `isReading` so the speaker shows its stop control while that message reads.                                                                                                                   |
| Voice             | A `readAloudVoice` name on `userSettings`, resolved against the browser's own list                 | Which voice speaks is a personal choice and follows the person, but voice names belong to a browser and OS, so the stored name is a hint: a device without that voice reads in its platform default instead of falling silent.                                                                                                                                                                                                                                |
| Voice list        | Read with `getVoices()` in the browser, re-read on `voiceschanged`                                 | The server cannot know the installed voices, and Chromium answers an empty list until it has loaded them, so the list is read again on the event. The picker offers the reply language's voices, default first, and still shows the stored choice when this device lacks it.                                                                                                                                                                                  |
| Offsets           | A per-message spoken offset, advanced only by consumed text                                        | Every stream chunk re-parses the reply, so the offset is what prevents saying the same words twice. It also lets the rule stay pure and directly testable.                                                                                                                                                                                                                                                                                                    |
| History           | Every message present at mount is marked spoken; only new replies are read                         | A reload must not start reading a stored conversation from the top. The composer passes the loaded thread, so the hook seeds offsets before the first stream.                                                                                                                                                                                                                                                                                                 |
| Enabling mid-turn | Starts at the next complete sentence                                                               | Text already on screen was not heard and re-reading it would be surprising; the offsets advance while the preference is off.                                                                                                                                                                                                                                                                                                                                  |
| Preference home   | A `readAloud` column on `userSettings`, read through `PersonalSettings` in `lib/identity/settings` | It is a personal accessibility preference, not an organization setting: it follows the person to another device and is unaffected by which organization is active. Identity owns the row, so the dashboard and the capability compose its published functions. A dedicated settings table keeps the better-auth `user` row out of app preferences and gives later personal settings a home; a row is created on the first change, so an absent row is the default. |
| Read model        | `profile(userId)` returns the person and every preference, defaulted for an absent settings row     | The page and the composer take one query and read a field, so a second personal setting does not add a query or a second reader. Defaults exist once, on the row read.                                                                                                                                                                                                                                                                                      |
| Writes            | One `Preferences` type and one `updatePreferences` writer taking `Partial<Preferences>` | Theme, time zone, read-aloud switch and voice share one type and one gateway method; the store writes only the fields the caller supplies, so the composer can change `readAloud` alone while the preferences form saves all four together.                                                                                                                                                                                                                                                                                          |
| Mutation          | The `preferences.update` capability, which the agent answers instead of acting, exposed through `updatePreferencesAction` and `setReadAloudAction` | Every user-facing mutation goes through the capability kernel; the capability answers the agent instead of acting, so the agent may not decide to speak for the person. The actions are thin wrappers, and the capability revalidates the dashboard.                                                                                                                                                                                                                                |
| Toggle            | Two controls, one capability: the composer's speaker and a switch under Settings → Preferences     | The speaker belongs where the speaking happens and saves immediately through `setReadAloudAction`, applying optimistically and reverting with an explanation when the save is refused. The settings switch sits in the Preferences card with one Save preferences button, so theme, time zone, read aloud and voice save together through `preferences.update`.                                                                                                                                                                       |
| Saving feedback   | The settings form announces `Preferences saved.`; the composer reports a refusal inline               | The settings form keeps the person's edits in place and shows the refusal when a save fails; the composer toggle has no form, so a refused save reverts and explains itself inline.                                                                                                                                                                                                                                                                         |
| Stopping          | Toggle-off, Stop prompt and unmount cancel the queue and mark the reply read                       | Speech outlives a component, and a stopped reply must not be spoken by the end-of-turn flush.                                                                                                                                                                                                                                                                                                                                                                 |
| Streaming         | The existing transport, made observable                                                            | The route already streams UI message parts; with a real provider its visible text arrives progressively. The scripted stub sent its whole answer as one delta, so it now streams a word per chunk and the e2e server spaces those chunks out.                                                                                                                                                                                                                 |
| Boundaries        | `browser-speech` is the only module that touches `speechSynthesis`                                 | The API is absent on the server, so support is read through `useSyncExternalStore` and the hooks run in effects, never at module scope. The pure rule is listed as a client-safe module, so the boundary test holds it to that.                                                                                                                                                                                                                               |

## Flow

1. The dashboard loads the thread and the person's stored preference in
   parallel; `PromptComposer` mounts with both, and `useReadAloud` seeds every
   loaded message as already spoken.
2. The agent's reply streams in. On each update the hook takes the last
   assistant message's prose, joins its text parts and asks `pendingSpeech` for
   the sentences past its offset. Complete sentences go to
   `speechSynthesis.speak`, in order; the incomplete tail waits. The utterance
   carries the stored voice when this browser has it, and the platform default
   when it does not.
3. The end of the turn (`isBusy` false) flushes the tail, so a reply without a
   final period is still read. Fenced code never reaches the synthesizer.
4. Stop prompt, toggling the speaker off, or leaving the composer calls
   `cancel()`, which empties the browser queue and marks the reply as read. Late
   end and error events from the cancelled queue are ignored, so they cannot
   clear the state of speech that replaced it.
5. A message's own speaker calls `readMessage`, which takes over the queue and
   reads that message from the top. Listening to a stored conversation therefore
   does not need the preference to be on.
6. The composer's speaker flips the preference optimistically and calls
   `setReadAloudAction`, which runs the `preferences.update` capability the agent
   answers instead of acting: authenticate, validate, `updatePreferences`,
   revalidate the dashboard. On refusal the control returns to the stored value
   and explains it inline. The settings page's Preferences card saves theme, time
   zone, read-aloud switch and voice together through `preferences.update` when
   the person presses Save preferences; a refusal shows an inline alert.
7. Failure codes from the synthesizer are mapped by `speechErrorMessage` into
   the hint line under the field; the person's own Stop stays quiet.

## Consequences

- No text leaves the browser for this feature and no audio is stored. The
  browser vendor's voices do the speaking, so quality and available languages
  vary by platform.
- Browser autoplay policy can require a gesture before the first utterance. The
  toggle is that gesture in normal use; a deployment that resumes a stored
  preference and speaks without any interaction may be silent until the person
  touches the page. This is a browser rule, not something the app can override.
- A reasoning model streams reasoning before visible text, so read aloud begins
  when the answer starts, not when the model starts working. The composer's
  "The agent is drafting…" line covers that window.
- `speechSynthesis` is not available everywhere; the composer's speaker still
  toggles the preference, nothing is spoken, and a reply card carries no speaker.
- Voice names are per browser and operating system, so a stored choice can name
  a voice another device does not have. That device reads in its own default and
  the picker still shows the saved name, marked as unavailable there, rather
  than silently dropping the preference.
- Asking for one reply to be read again takes over the queue: speech already
  playing is cancelled, and a reply that is still streaming is not resumed
  afterwards. One voice, one thing being said at a time.
- The e2e suite installs a fake synthesizer, so it proves the chunking,
  persistence and stop behaviour but not the vendor voice. Listening to one real
  reply is still the only check of the audio itself.
- The preference is app-owned in `userSettings`, one row per person, read
  explicitly rather than through the session user. Writes upsert, so the first
  change creates the row and later ones update it without a read first.
- Settings are identity's because the row belongs to the person; the speaking
  rules stay in `ai`. The split is recorded in
  [module-boundaries](module-boundaries.md#why-settings-live-with-the-owner-not-with-the-feature)
  so the next personal preference lands in identity rather than a new context.

## Deferred

- A speaking rate, and a different voice per language.
- Per-surface scope (a workspace chat could have its own preference).
- On-device synthesis and non-English replies.
- Reading tool results on request.
- Keyboard shortcut for the speaker, and pause/resume controls.
