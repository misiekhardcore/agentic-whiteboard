# One shell, and the workspaces index

Status: accepted
Date: 2026-11-28

## Context

v2's signed-in root rendered a single demo document. There was no container, no
navigation and no page that listed an organization's workspaces; every surface hung
off `/w/:id`, a URL a person had to already know. The parity ticket (#94) asks
for the shell every other surface renders inside, and for the index that answers
"what do I have".

v2's workspace row carried only its name, document room and archive time, so the
index had no stage, no preview text and no activity to show. The board (#87) is
the same data in stage columns; the bell (#84), tasks (#84), billing (#96),
profile and the organization switcher (#95) and live delivery (#104) are separate
slices. This slice must leave the seams each one mounts into without pretending
to ship them.

## Decisions

| Area              | Decision                                                                                                                                            | Why                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| One layout        | `app/(app)/layout.tsx` resolves the actor and mounts `AppShell`; no page renders a header, navigation or organization                                     | A container each page opts into drifts; the shell is one edit and every new route inherits it.                                                   |
| Organization facts     | `resolveSessionActor` resolves the organization's name and the person's role with one membership read; `SessionActor` carries both                        | The header states the organization and the navigation needs the role; a second lookup per page would be a second answer.                              |
| Navigation        | `navigationFor` builds the items and filters Members with `can(actor, "member_read", …)`                                                            | Hiding an item is presentation. The same rule is enforced by `organization_read`, so a direct request is refused by the capability.              |
| Settings entries  | `navigationFor` always lists General and the Organization section; the section is labelled "Organization" on a personal organization and "Members" on a shared one, where `can(actor, "member_read", …)` decides | A personal organization's section is where it starts or joins an organization, so hiding it would leave the create
form unreachable; a shared organization's section is a member list, so only the roles that may manage it see it. |
| Routes            | v1's table in
`src/routes.ts`; `/workspaces`, `/workspaces/:id`, `/dashboard/settings`, `/dashboard/organization`; `/w/:id` deleted                  | One place builds a URL, so moving a route is one edit rather than a search for string fragments.                                                  |
| Index read        | `workspace_list`: organization from `authorize`, no `changes` declared, so it is a read                  | The index is one capability, its organization cannot be supplied by a caller, and #104 has the dataset to publish.                                    |
| Ordering          | The capability sorts by `lastActivityAt`; the store does not decide                                                                                 | "Newest activity first" is the same rule the board will read; it is testable without SQL.                                                        |
| Stage             | `workspace.status` stores `PLANNING`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`; the card labels it                                                          | The board's columns are the same value; archiving stays a separate lifecycle fact so an archived workspace keeps its stage.                       |
| Preview           | `workspace.description` is the card's sentence and the second field search reads                                                                     | A workspace has one description; previewing document content would be a second copy owned by a room.                                             |
| Activity          | Append-only `workspace_activity` rows (`workspace`, `actor`, `kind`, `created_at`); the index reads the newest row per workspace in one `DISTINCT ON` | "Last activity" and "who touched it" are facts of their own; creation writes its row in the create transaction, so a card cannot claim a change that did not commit. |
| Surfaces          | Every workspace has both surfaces from creation, so `@v2/db` states the whole workspace vocabulary (`doc`, `canvas`) on every row              | The document room is written with the workspace; the canvas room is the workspace id and opens on demand.
Nothing adds or removes a surface, so the index never reads a content room to answer.
| Search            | Client-side over the page's rows, with a pure matcher that folds case, combining marks and non-decomposing letters (Polish `ł`, Nordic `ø`)          | Typing should not cost a request, and "café" must find "cafe"; the matcher is a unit, not a query the database has to reproduce.                  |
| Missing and error | `notFound()` renders a workspace not-found page with a link to the index; `(app)/error.tsx` retries from inside the shell                           | A missing id is a page, not an exception, and retrying must not lose the session the shell already resolved.                                      |
| Loading           | `workspaces/[id]/loading.tsx` renders the page's real frame                                                                                          | A skeleton of the thing that is arriving is orientation; a spinner on a blank screen is not.                                                      |
| Keyboard          | A skip link first in the tab order, `main` as the focus target, a global `:focus-visible` ring, one tab stop per card                                | The shell is reachable without a pointer, and no overlay is open to trap focus.                                                                   |

## Consequences

- A new signed-in route is a page and a routes-table entry; it does not grow the
  shell.
- The navigation cannot show a link a role may not follow, and the capability
  still refuses the URL if it is typed.
- `workspace.status`, `workspace.description` and `workspace_activity` are the
  board's and activity slice's starting point; neither has to invent a second
  index or a second timestamp.
- The index's newest-activity query is one extra statement per page, not one per
  card.
- Search is limited to the rows the page read; paging the index is a later
  decision, not a hidden query parameter.

## Deferred

- Tasks, Activity (the page) and Billing navigation items and their routes:
  #84, #87 and #96 own those surfaces, and the shell never links a page that
  would 404.
- The notification bell: the header exposes a named slot for #84. Bell rows use `notification`; all other feedback follows [messages](messages.md).
- Live refresh of the index: the capability declares its dataset; #104 owns the
  publication and the socket.
- A page at `/dashboard`: its own slice; `/` opens the index until then.

## Revision 2026-12-13: every workspace has both surfaces

The index first answered `surfaces: ["doc"]` as a placeholder until the canvas
slice existed. The canvas now ships: its room is the workspace id, on demand, so
there is no row that could add or remove it. Every workspace therefore reports
both `doc` and `canvas`, and the rule lives in `@v2/db` beside the index read
rather than in a literal another surface has to remember.

## Revision 2026-12-10: creating a workspace asks for its name and description

The shell's "Create new workspace" and the index's buttons created a row
straight away, so every new workspace was called "Untitled workspace" until
someone renamed it from its page. All four entry points (the shell sidebar, the
dashboard header, the index header and the empty index) now open one dialog that
asks for the name and an optional description. The action turns the form into
`workspace_create`, which writes both fields in its own transaction; the agent
still gets the default name, because a run names a workspace for its own reason.

## Revision 2026-12-10: the agent panel keeps its place while the page scrolls

The panel first sat in the scrolling `main` with `position: sticky` and the
viewport's height. But the row that holds it was clamped to the height of
`main`, and the page inside it overflowed, so the sticky box had no room to
move and scrolled away with the content: at the end of a workspace the panel's
composer sat below the fold.

On a wide window the row now fills `main` and the page content has its own
scroll column; the panel is a plain full-height column beside it. The page
scrolls, the panel does not. On a narrow window the panel still sits below the
page and the whole surface scrolls as one, because a 70dvh panel under a
scrolling page is easier to reach than two nested scroll areas.
