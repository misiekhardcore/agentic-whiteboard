# One workspace reader: the store returns the record

Status: accepted
Date: 2026-12-14

## Context

The capability kernel declares a `WorkspaceReader` port with two reads, `findById`
returning a `WorkspaceRecord` and `list` returning `WorkspaceSummaryRecord[]`. The
database store returned rows of its own: a `Date` for `lastActivityAt`, a `Date`
or `null` for `archivedAt`, and `archivedAt` standing in for `archived`. So three
places mapped a row to a record — the web app's dependencies, the agent service's
reader, and the agent store's `findWorkspace`. A change to a workspace column meant
three edits, and each copy was exercised only by the path that read it.

## Decisions

| Area | Decision | Why |
| --- | --- | --- |
| One mapping | `workspaceStores.findById` returns `WorkspaceRecord` and `workspaceStores.list` returns `WorkspaceSummaryRecord`, both declared by `@v2/capabilities` | A row is mapped where the row is read, so a column change is one edit |
| Adapters | The web app and the agent service hand the store to the kernel as the reader, with no wrapper object | An adapter that only reshapes data is a second copy of the mapping |
| Timestamps | The store writes the ISO strings the record declares (`lastActivityAt`, `archivedAt`); `archived` is a boolean derived from the stamp | The contract's shape is the store's shape, and no caller converts a `Date` again |
| Agent store | `AgentStore.findWorkspace` is deleted; a database-backed agent reads through the workspace store | Two readers of one row are two mappings, and the agent store owns runs, not workspaces |
| Package edge | `packages/db` depends on `@v2/capabilities` for the record types | The kernel declares the port; the adapter implements it. The kernel still imports no database client. |
| Test-only agent | Without a database, the agent's `findById` refuses, and a test passes its own `workspaces` reader | A fake that answers a workspace read would be a fourth mapping |

## Consequences

- A workspace column change is one edit in `packages/db`, and the store's tests
  state the record shape both reads return.
- The agent service and the web app share one reader, so a read cannot answer two
  shapes.
- The agent store no longer reads the workspace table; a test that runs without a
  database must supply the workspaces it expects.
