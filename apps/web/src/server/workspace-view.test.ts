import type { WorkspaceRecord } from "@v2/capabilities";
import type { Actor, RoomOwnerPort } from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "./identity/types";

const actor: Actor = { type: "user", userId: "user-1", accountId: "account-1" };

const session: SessionActor = {
  actor,
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  account: { id: "account-1", organizationId: "account-1", name: "Demo account" },
  role: "owner",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  accountId: "account-1",
  docRoomId: "doc-1",
  archived: false,
};

const state = vi.hoisted((): { rooms: RoomOwnerPort; workspace: WorkspaceRecord | null } => ({
  rooms: null as unknown as RoomOwnerPort,
  workspace: null,
}));

vi.mock("@/src/server/dependencies", async () => {
  const capabilities = await import("@v2/capabilities/testing");
  const contracts = await import("@v2/contracts/testing");

  return {
    getDependencies: () => ({
      workspaces: {
        ...capabilities.unusedWorkspaces,
        findById: (id: string) =>
          Promise.resolve(
            state.workspace !== null && state.workspace.id === id ? state.workspace : null,
          ),
      },
      rooms: state.rooms,
      organizations: capabilities.unusedOrganizations,
      people: capabilities.unusedPeople,
      billing: capabilities.unusedBilling,
      threads: capabilities.unusedThreads,
      media: contracts.unconfiguredMediaStorage(),
      mediaRows: {
        findById: () => Promise.resolve(null),
        insert: () => Promise.reject(new Error("media insert was not expected")),
        remove: () => Promise.reject(new Error("media remove was not expected")),
      },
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
        room: { kind: "doc", id: "doc-1", accountId: "account-1" },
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
    });
  });

  it("renders a missing workspace as not found", async () => {
    const view = await loadWorkspaceView("ws-missing", session);

    expect(view).toMatchObject({ state: "refused", code: "not-found" });
  });
});
