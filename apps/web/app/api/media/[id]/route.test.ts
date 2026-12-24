import { createInMemoryMediaStorage } from "@v2/contracts/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

type RouteState = {
  session: SessionActor | null;
  storage: ReturnType<typeof createInMemoryMediaStorage>;
  rows: Map<string, MediaRow>;
  unconfigured: boolean;
};

const state = await vi.hoisted(async (): Promise<RouteState> => ({
  session: null,
  storage: (await import("@v2/contracts/testing")).createInMemoryMediaStorage(),
  rows: new Map(),
  unconfigured: false,
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    workspaces: {},
    rooms: {},
    organizations: {},
    billing: {},
    threads: {},
    media: state.unconfigured
      ? {
          put: () => Promise.reject(new Error("no storage")),
          read: () => Promise.reject(new Error("no storage")),
          remove: () => Promise.reject(new Error("no storage")),
        }
      : state.storage,
    mediaRows: {
      findById: (id: string) => Promise.resolve(state.rows.get(id) ?? null),
      insert: (row: MediaRow) => {
        state.rows.set(row.id, row);
        return Promise.resolve();
      },
      remove: (id: string) => {
        state.rows.delete(id);
        return Promise.resolve();
      },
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

import { DELETE, GET } from "./route";

import type { SessionActor } from "@/src/server/identity/types";

type MediaRow = {
  id: string;
  uploadedByUserId: string;
  organizationId: string;
  contentType: string;
  byteSize: number;
  storageKey: string;
};

const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);

const row: MediaRow = {
  id: "media-a",
  uploadedByUserId: "user-1",
  organizationId: "org-a",
  contentType: "image/png",
  byteSize: bytes.byteLength,
  storageKey: "media-a",
};

function actorIn(organizationId: string, userId = "user-1"): SessionActor {
  return {
    actor: { type: "user", userId, organizationId, memberId: "member-1" },
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    organization: {
      id: organizationId,
      name: "Demo organization",
      personal: organizationId === "user-1",
    },
    role: "owner",
  };
}

function get(id = "media-a"): Promise<Response> {
  return GET(new Request(`http://localhost/api/media/${id}`), {
    params: Promise.resolve({ id }),
  });
}

function remove(id = "media-a"): Promise<Response> {
  return DELETE(new Request(`http://localhost/api/media/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  state.session = null;
  state.unconfigured = false;
  state.storage = createInMemoryMediaStorage({
    objects: [
      {
        key: row.storageKey,
        bytes: bytes.buffer.slice(0),
        contentType: "image/png",
      },
    ],
  });
  state.rows = new Map([[row.id, row]]);
});

describe("the file route", () => {
  it("serves the bytes to its organization with the row's type", async () => {
    state.session = actorIn("org-a");

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("answers another person in another organization as not found", async () => {
    state.session = actorIn("org-b", "user-2");

    expect((await get()).status).toBe(404);
  });

  it("serves the uploader their own picture from every organization", async () => {
    state.session = actorIn("org-b");

    expect((await get()).status).toBe(200);
  });

  it("answers 503 rather than 404 when the deployment stores no media", async () => {
    state.session = actorIn("org-a");
    state.unconfigured = true;

    expect((await get()).status).toBe(503);
  });

  it("answers a row whose object is gone as not found", async () => {
    state.session = actorIn("org-a");
    await state.storage.remove(row.storageKey);

    expect((await get()).status).toBe(404);
  });

  it("removes the file for its uploader", async () => {
    state.session = actorIn("org-a");

    expect((await remove()).status).toBe(204);
    expect(state.rows.size).toBe(0);
    expect((await get()).status).toBe(404);
  });

  it("answers a teammate's delete as not found", async () => {
    state.session = {
      ...actorIn("org-a"),
      actor: { memberId: "member-1", type: "user", userId: "user-2", organizationId: "org-a" },
    };

    expect((await remove()).status).toBe(404);
    expect(state.rows.size).toBe(1);
  });
});
