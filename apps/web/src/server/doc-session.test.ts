import type { WorkspaceRecord } from "@v2/capabilities";
import type { UserActor } from "@v2/contracts";
import { verifyRoomToken } from "@v2/contracts";
import type { FetchLike } from "@v2/room-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DocService } from "./doc-service";
import type { SessionActor } from "./identity/types";

const actor: UserActor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const outsider: UserActor = {
  memberId: "member-1",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};

function sessionOf(who: UserActor): SessionActor {
  return {
    actor: who,
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    organization: {
      id: who.organizationId,
      name: who.organizationId === who.userId ? "Ada" : "Demo organization",
      personal: who.organizationId === who.userId,
    },
    role: "owner",
  };
}

const service: DocService = {
  wsUrl: "ws://127.0.0.1:3003",
  httpUrl: "http://127.0.0.1:3003",
  secret: "doc-secret",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
  permission: "edit",
};

const state = vi.hoisted((): { workspace: WorkspaceRecord | null } => ({ workspace: null }));

vi.mock("@/src/server/dependencies", async () => {
  const capabilities = await import("@v2/capabilities");
  const contracts = await import("@v2/contracts/testing");

  return {
    getDependencies: () => ({
      workspaces: {
        ...capabilities.absentPorts.workspaces,
        findById: (id: string) =>
          Promise.resolve(
            state.workspace !== null && state.workspace.id === id ? state.workspace : null,
          ),
      },
      rooms: contracts.createInMemoryRoomOwner({
        rooms: [
          {
            room: { kind: "doc", id: "doc-1", organizationId: "org-1" },
            content: {},
            revision: "rev-1",
          },
        ],
      }),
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

const { loadDocSession } = await import("./doc-session");

const healthy: FetchLike = () => Promise.resolve(new Response("{}", { status: 200 }));
const unhealthy: FetchLike = () => Promise.resolve(new Response("", { status: 503 }));

beforeEach(() => {
  state.workspace = workspace;
});

describe("loadDocSession", () => {
  it("mints a write token naming the workspace's document room", async () => {
    const session = await loadDocSession({
      workspaceId: "ws-1",
      session: sessionOf(actor),
      service,
      fetchImpl: healthy,
    });

    if (session.state !== "ready") throw new Error("expected a ready session");

    expect(session.connection).toMatchObject({
      url: "ws://127.0.0.1:3003",
      documentName: "doc-1",
      readOnly: false,
    });
    expect(
      verifyRoomToken({
        token: session.connection.token,
        audience: "doc",
        secret: service.secret,
      }),
    ).toMatchObject({
      userId: "user-1",
      roomId: "doc-1",
      organizationId: "org-1",
      permission: "write",
      readOnly: false,
    });
  });

  it("mints a read-only token for an archived workspace", async () => {
    state.workspace = { ...workspace, archived: true };

    const session = await loadDocSession({
      workspaceId: "ws-1",
      session: sessionOf(actor),
      service,
      fetchImpl: healthy,
    });

    if (session.state !== "ready") throw new Error("expected a ready session");

    expect(session.connection.readOnly).toBe(true);
    expect(
      verifyRoomToken({
        token: session.connection.token,
        audience: "doc",
        secret: service.secret,
      }),
    ).toMatchObject({ permission: "write", readOnly: true });
  });

  it("refuses a workspace in another organization", async () => {
    const session = await loadDocSession({
      workspaceId: "ws-1",
      session: sessionOf(outsider),
      service,
      fetchImpl: healthy,
    });

    expect(session).toMatchObject({ state: "refused", code: "not-found" });
  });

  it("reports the service as unavailable when the health probe fails", async () => {
    const session = await loadDocSession({
      workspaceId: "ws-1",
      session: sessionOf(actor),
      service,
      fetchImpl: unhealthy,
    });

    expect(session).toMatchObject({ state: "unavailable" });
  });

  it("reports an unconfigured deployment as unavailable", async () => {
    const session = await loadDocSession({
      workspaceId: "ws-1",
      session: sessionOf(actor),
      service: null,
      fetchImpl: healthy,
    });

    expect(session).toMatchObject({ state: "unavailable" });
  });
});
