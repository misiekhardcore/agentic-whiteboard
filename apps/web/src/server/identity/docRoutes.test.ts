import { beforeEach, describe, expect, it, vi } from "vitest";

type RouteState = {
  session: SessionActor | null;
  workspaceOrganizationId: string;
  saved: unknown[];
};

const state = vi.hoisted((): RouteState => ({
  session: null,
  workspaceOrganizationId: "org-a",
  saved: [],
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    workspaces: {
      list: () => Promise.resolve([]),
      create: () => Promise.reject(new Error("create was not expected")),
      findById: (id: string) =>
        Promise.resolve(
          id === "ws-a"
            ? {
                id: "ws-a",
                name: "Brief",
                organizationId: state.workspaceOrganizationId,
                docRoomId: "doc-a",
                archived: false,
              }
            : null,
        ),
    },
    rooms: {
      save: (input: unknown) => {
        state.saved.push(input);
        return Promise.resolve({ revision: "rev-1" });
      },
      snapshot: () => Promise.reject(new Error("not used")),
      apply: () => Promise.reject(new Error("not used")),
      revoke: () => Promise.reject(new Error("not used")),
    },
  }),
}));

vi.mock("@/src/server/identity/organization-gateway", () => ({
  organizationGateway: () => ({}),
}));

vi.mock("@/src/server/identity/people-gateway", () => ({
  peopleGateway: () => ({}),
}));

vi.mock("@/src/server/realtime/publisher", () => ({
  changesPublisher: () => () => undefined,
}));

import { POST as saveRoute } from "../../../app/api/doc/[workspaceId]/save/route";

import type { SessionActor } from "./types";

function actorIn(organizationId: string): SessionActor {
  return {
    actor: {
      type: "user",
      userId: "user-1",
      organizationId,
      memberId: organizationId === "user-1" ? "member_personal_user-1" : `member-${organizationId}`,
    },
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    organization: {
      id: organizationId,
      name: organizationId === "user-1" ? "Ada" : "Demo organization",
      personal: organizationId === "user-1",
    },
    role: organizationId === "user-1" ? null : "owner",
  };
}

function callSave(workspaceId = "ws-a") {
  return saveRoute(
    new Request(`http://localhost/api/doc/${workspaceId}/save`, { method: "POST" }),
    {
      params: Promise.resolve({ workspaceId }),
    },
  );
}

beforeEach(() => {
  state.session = null;
  state.workspaceOrganizationId = "org-a";
  state.saved = [];
});

describe("document mutation routes", () => {
  it("refuses a save before touching the room when there is no session", async () => {
    const response = await callSave();

    expect(response.status).toBe(401);
    expect(state.saved).toEqual([]);
  });

  it("refuses a save rendered under organization A when the session now says B", async () => {
    state.session = actorIn("org-b");

    const response = await callSave();

    expect(response.status).toBe(404);
    expect(state.saved).toEqual([]);
  });

  it("saves for the session that owns the workspace", async () => {
    state.session = actorIn("org-a");

    const response = await callSave();

    expect(response.status).toBe(200);
    expect(state.saved).toHaveLength(1);
  });
});
