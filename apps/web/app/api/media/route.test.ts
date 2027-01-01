import { isRecord, MAX_MEDIA_BYTES } from "@v2/contracts";
import { createInMemoryMediaStorage } from "@v2/contracts/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

type RouteState = {
  session: SessionActor | null;
  storage: ReturnType<typeof createInMemoryMediaStorage>;
  rows: Map<string, unknown>;
  workspaceOrganizationId: string;
};

const state = await vi.hoisted(async (): Promise<RouteState> => ({
  session: null,
  storage: (await import("@v2/contracts/testing")).createInMemoryMediaStorage(),
  rows: new Map(),
  workspaceOrganizationId: "org-a",
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    workspaces: {
      list: () => Promise.resolve([]),
      create: () => Promise.reject(new Error("create was not expected")),
      setArchived: () => Promise.reject(new Error("setArchived was not expected")),
      update: () => Promise.reject(new Error("update was not expected")),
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
    rooms: {},
    organizations: {},
    billing: {},
    threads: {},
    media: state.storage,
    mediaRows: {
      findById: (id: string) => Promise.resolve(state.rows.get(id) ?? null),
      insert: (row: { id: string }) => {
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

import { POST } from "./route";

import type { SessionActor } from "@/src/server/identity/types";

const png = (): Uint8Array<ArrayBuffer> =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);

function actorIn(organizationId: string): SessionActor {
  return {
    actor: { type: "user", userId: "user-1", organizationId, memberId: `member-${organizationId}` },
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    organization: {
      id: organizationId,
      name: "Demo organization",
      personal: organizationId === "user-1",
    },
    role: "owner",
  };
}

function upload(
  file: { bytes: Uint8Array<ArrayBuffer>; type: string },
  workspaceId = "ws-a",
): Request {
  const form = new FormData();
  form.set("workspaceId", workspaceId);
  form.set("file", new File([file.bytes], "image.png", { type: file.type }));

  return new Request("http://localhost/api/media", { method: "POST", body: form });
}

beforeEach(() => {
  state.session = null;
  state.storage = createInMemoryMediaStorage();
  state.rows = new Map();
  state.workspaceOrganizationId = "org-a";
});

describe("the upload route", () => {
  it("refuses an upload with no session", async () => {
    const response = await POST(upload({ bytes: png(), type: "image/png" }));

    expect(response.status).toBe(401);
  });

  it("stores one image and answers its id", async () => {
    state.session = actorIn("org-a");

    const response = await POST(upload({ bytes: png(), type: "image/png" }));
    const body: unknown = await response.json();
    if (!isRecord(body) || typeof body.id !== "string") {
      throw new Error("The upload did not answer its id.");
    }

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(state.rows.size).toBe(1);
    await expect(state.storage.read(body.id)).resolves.not.toBeNull();
  });

  it("refuses a declared type outside the list", async () => {
    state.session = actorIn("org-a");

    const response = await POST(upload({ bytes: png(), type: "text/plain" }));

    expect(response.status).toBe(415);
    expect(state.rows.size).toBe(0);
  });

  it("refuses a workspace in another organization as not found", async () => {
    state.session = actorIn("org-b");

    const response = await POST(upload({ bytes: png(), type: "image/png" }));

    expect(response.status).toBe(404);
  });

  it("refuses a declared length above the ceiling before reading the body", async () => {
    state.session = actorIn("org-a");

    const request = new Request("http://localhost/api/media", {
      method: "POST",
      headers: { "content-length": String(MAX_MEDIA_BYTES + 2 * 1024 * 1024) },
      body: "not a form",
    });

    const response = await POST(request);

    expect(response.status).toBe(413);
  });

  it("answers 503 when the deployment stores no media", async () => {
    state.session = actorIn("org-a");
    state.storage = {
      put: () => Promise.reject(new Error("no storage")),
      read: () => Promise.reject(new Error("no storage")),
      remove: () => Promise.reject(new Error("no storage")),
    };

    const response = await POST(upload({ bytes: png(), type: "image/png" }));

    expect(response.status).toBe(503);
    expect(state.rows.size).toBe(0);
  });
});
