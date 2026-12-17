import type { ChangeBatch } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type RouteState = {
  session: SessionActor | null;
  accountId: string;
  published: ChangeBatch[][];
};

const state = vi.hoisted((): RouteState => ({
  session: null,
  accountId: "acct-a",
  published: [],
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    workspaces: {
      findById: (id: string) =>
        Promise.resolve(
          id === "ws-a"
            ? {
                id: "ws-a",
                name: "Brief",
                accountId: state.accountId,
                docRoomId: "doc-a",
                archived: false,
              }
            : null,
        ),
    },
    rooms: {
      save: () => Promise.resolve({ revision: "rev-7" }),
      snapshot: () => Promise.reject(new Error("snapshot was not expected")),
      apply: () => Promise.reject(new Error("apply was not expected")),
      revoke: () => Promise.reject(new Error("revoke was not expected")),
    },
    organizations: {},
    people: {},
    billing: {},
    threads: {},
    media: {},
    mediaRows: {},
  }),
}));

vi.mock("@/src/server/realtime/publisher", () => ({
  changesPublisher: () => (batches: readonly ChangeBatch[]) => {
    state.published.push([...batches]);
  },
}));

const { POST } = await import("./route");

function actorIn(accountId: string): SessionActor {
  return {
    actor: { type: "user", userId: "user-1", accountId, memberId: `member-${accountId}` },
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    account: { id: accountId, organizationId: accountId, name: "Demo account" },
    role: "owner",
  };
}

function save(workspaceId = "ws-a"): Promise<Response> {
  return POST(new Request(`http://app.test/api/doc/${workspaceId}/save`, { method: "POST" }), {
    params: Promise.resolve({ workspaceId }),
  });
}

beforeEach(() => {
  state.session = actorIn("acct-a");
  state.accountId = "acct-a";
  state.published = [];
});

describe("the document save route", () => {
  it("publishes the workspace the save changed for an open tab", async () => {
    const response = await save();

    expect(response.status).toBe(200);
    expect(state.published).toEqual([[{ topic: "app:org:acct-a", keys: ["workspace:ws-a"] }]]);
  });

  it("publishes nothing when the save is refused", async () => {
    state.accountId = "acct-b";

    expect((await save()).status).toBe(404);
    expect(state.published).toEqual([]);
  });
});
