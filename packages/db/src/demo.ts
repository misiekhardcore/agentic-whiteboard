import type { WorkspaceStatus } from "@v2/contracts";

/**
 * The workspaces this slice renders. They are deliberately known, seeded rows:
 * accounts and workspace creation arrive in later slices, and the page needs
 * something to read until then. One is archived so the read-only path is
 * reachable in a browser rather than only in a test.
 */
export type DemoWorkspace = {
  id: string;
  accountId: string;
  name: string;
  description: string;
  status: WorkspaceStatus;
  docRoomId: string;
  updatedAt: Date;
  archivedAt?: Date;
};

export const DEMO_WORKSPACE: DemoWorkspace = {
  id: "ws_demo",
  accountId: "acct_demo",
  name: "Demo workspace",
  description: "Where the v2 document editor and its room owner are exercised.",
  status: "IN_PROGRESS",
  docRoomId: "doc_demo",
  updatedAt: new Date("2026-11-24T09:00:00.000Z"),
};

export const DEMO_ARCHIVED_WORKSPACE: DemoWorkspace = {
  id: "ws_demo_archived",
  accountId: "acct_demo",
  name: "Archived planning notes",
  description: "The planning notes from before v2 was cut, kept read-only.",
  status: "DONE",
  docRoomId: "doc_demo_archived",
  updatedAt: new Date("2026-11-01T09:00:00.000Z"),
  archivedAt: new Date("2026-11-01T09:00:00.000Z"),
};

export const DEMO_WORKSPACES: DemoWorkspace[] = [DEMO_WORKSPACE, DEMO_ARCHIVED_WORKSPACE];

/** The activity the seeded workspaces own, so the index has a last activity to show. */
export const DEMO_WORKSPACE_ACTIVITIES = [
  {
    id: "wa_demo",
    workspaceId: DEMO_WORKSPACE.id,
    kind: "created",
    createdAt: DEMO_WORKSPACE.updatedAt,
  },
  {
    id: "wa_demo_archived",
    workspaceId: DEMO_ARCHIVED_WORKSPACE.id,
    kind: "created",
    createdAt: DEMO_ARCHIVED_WORKSPACE.updatedAt,
  },
];
