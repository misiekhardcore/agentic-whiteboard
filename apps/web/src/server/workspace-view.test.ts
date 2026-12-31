import type { WorkspaceRecord } from "@v2/capabilities";
import type { RoomOwnerPort } from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "./identity/types";

const actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
} as const;

const session: SessionActor = {
  actor,
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "org-1", name: "Demo organization", personal: false },
  role: "owner",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
};

const state = await vi.hoisted(
  async (): Promise<{ rooms: RoomOwnerPort; workspace: WorkspaceRecord | null }> => {
    const { createInMemoryRoomOwner } = await import("@v2/contracts/testing");

    return {
      rooms: createInMemoryRoomOwner({ rooms: [] }),
      workspace: null,
    };
  },
);

vi.mock("@/src/server/dependencies", async () => {
  const capabilities = await import("@v2/capabilities");

  return {
    getDependencies: () => ({
      workspaces: {
        ...capabilities.absentPorts.workspaces,
        findById: (id: string) =>
          Promise.resolve(
            state.workspace !== null && state.workspace.id === id ? state.workspace : null,
          ),
      },
      rooms: state.rooms,
    }),
  };
});

vi.mock("@/src/server/identity/organization-gateway", () => ({
  organizationGateway: () => ({}),
}));

vi.mock("@/src/server/identity/people-gateway", () => ({
  peopleGateway: () => ({}),
}));

vi.mock("@/src/server/realtime/publisher", () => ({
  changesPublisher: () => () => undefined,
}));

const { loadWorkspaceView } = await import("./workspace-view");

beforeEach(() => {
  state.workspace = workspace;
  state.rooms = createInMemoryRoomOwner({
    rooms: [
      {
        room: { kind: "doc", id: "doc-1", organizationId: "org-1" },
        content: {},
        revision: "rev-1",
      },
    ],
  });
});

describe("loadWorkspaceView", () => {
  it("shows the workspace name and the revision the room owner reports", async () => {
    const view = await loadWorkspaceView("ws-1", session);

    expect(view).toEqual({
      state: "ready",
      title: "Product brief",
      revision: "rev-1",
      readOnly: false,
      permission: "edit",
      archived: false,
    });
  });

  it("keeps the workspace readable when the room owner is down", async () => {
    state.rooms = {
      snapshot: () => Promise.reject(new RoomOwnerError("not-found", "No room")),
      apply: () => Promise.reject(new RoomOwnerError("unavailable", "No room")),
      save: () => Promise.reject(new RoomOwnerError("not-found", "No room")),
      revoke: () => Promise.resolve(),
    };

    const view = await loadWorkspaceView("ws-1", session);

    expect(view).toEqual({
      state: "ready",
      title: "Product brief",
      revision: null,
      readOnly: false,
      permission: "edit",
      archived: false,
    });
  });

  it("renders a missing workspace as not found", async () => {
    const view = await loadWorkspaceView("ws-missing", session);

    expect(view).toMatchObject({ state: "refused", code: "not-found" });
  });
});
