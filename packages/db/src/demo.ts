import type { WorkspaceStatus } from "@v2/contracts";

export type DemoWorkspace = {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  status: WorkspaceStatus;
  docRoomId: string;
  updatedAt: Date;
  archivedAt?: Date;
};

export const DEMO_WORKSPACE: DemoWorkspace = {
  id: "ws_demo",
  organizationId: "org_demo",
  name: "Demo workspace",
  description: "Where the v2 document editor and its room owner are exercised.",
  status: "IN_PROGRESS",
  docRoomId: "doc_demo",
  updatedAt: new Date("2026-11-24T09:00:00.000Z"),
};

export const DEMO_ARCHIVED_WORKSPACE: DemoWorkspace = {
  id: "ws_demo_archived",
  organizationId: "org_demo",
  name: "Archived planning notes",
  description: "The planning notes from before v2 was cut, kept read-only.",
  status: "DONE",
  docRoomId: "doc_demo_archived",
  updatedAt: new Date("2026-11-01T09:00:00.000Z"),
  archivedAt: new Date("2026-11-01T09:00:00.000Z"),
};

export const DEMO_WORKSPACES: DemoWorkspace[] = [DEMO_WORKSPACE, DEMO_ARCHIVED_WORKSPACE];

export const DEMO_WORKSPACE_ACTIVITIES = [
  {
    id: "wa_demo",
    workspaceId: DEMO_WORKSPACE.id,
    organizationId: DEMO_WORKSPACE.organizationId,
    kind: "CREATED",
    createdAt: DEMO_WORKSPACE.updatedAt,
  },
  {
    id: "wa_demo_archived",
    workspaceId: DEMO_ARCHIVED_WORKSPACE.id,
    organizationId: DEMO_ARCHIVED_WORKSPACE.organizationId,
    kind: "CREATED",
    createdAt: DEMO_ARCHIVED_WORKSPACE.updatedAt,
  },
];
