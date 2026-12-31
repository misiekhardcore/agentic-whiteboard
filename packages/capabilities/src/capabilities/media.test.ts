import type { Actor, MediaStoragePort } from "@v2/contracts";
import { MediaStorageError } from "@v2/contracts";
import { createInMemoryMediaStorage } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import type { CapabilityContext, MediaRow, MediaRowStore, WorkspaceRecord } from "../index";
import { invoke, mediaCreate, mediaDelete, mediaRead } from "../index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const teammate: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-2",
  organizationId: "org-1",
};
const outsider: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-3",
  organizationId: "org-2",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
  permission: "edit",
};

const archived: WorkspaceRecord = { ...workspace, id: "ws-archived", archived: true };

const pngBytes = (): ArrayBuffer =>
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]).buffer;

function rowsOf(): MediaRowStore & { all(): MediaRow[] } {
  const rows = new Map<string, MediaRow>();

  return {
    findById: (id) => Promise.resolve(rows.get(id) ?? null),
    insert: (row) => {
      rows.set(row.id, row);
      return Promise.resolve();
    },
    remove: (id) => {
      rows.delete(id);
      return Promise.resolve();
    },
    all: () => [...rows.values()],
  };
}

type Harness = {
  storage: MediaStoragePort & { keys(): string[] };
  rows: MediaRowStore & { all(): MediaRow[] };
};

function harness(storage: MediaStoragePort = createInMemoryMediaStorage()): Harness {
  const fake = storage as MediaStoragePort & { keys?: () => string[] };

  return {
    storage: { ...storage, keys: fake.keys ?? (() => []) },
    rows: rowsOf(),
  };
}

function context(actor: Actor, driven: Harness = harness()): CapabilityContext & Harness {
  return {
    actor,
    workspaces: {
      findById: (id) => {
        if (id === workspace.id) return Promise.resolve(workspace);
        if (id === archived.id) return Promise.resolve(archived);
        return Promise.resolve(null);
      },
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("workspace_create was not expected")),
      restoreWithinLimit: () => Promise.reject(new Error("workspace_restore was not expected")),
      remove: () => Promise.reject(new Error("workspace_delete was not expected")),
      setArchived: () => Promise.reject(new Error("workspace.setArchived was not expected")),
      move: () => Promise.reject(new Error("workspace_move was not expected")),
      update: () => Promise.reject(new Error("workspace_update was not expected")),
    },
    rooms: {
      snapshot: () => Promise.reject(new Error("rooms.snapshot was not expected")),
      apply: () => Promise.reject(new Error("rooms.apply was not expected")),
      save: () => Promise.reject(new Error("rooms.save was not expected")),
      revoke: () => Promise.reject(new Error("rooms.revoke was not expected")),
    },
    media: driven.storage,
    mediaRows: driven.rows,
    ...driven,
  };
}

const upload = { workspaceId: workspace.id, contentType: "image/png", bytes: pngBytes() };

describe("media_create", () => {
  it("stores the object and the row for the organization, and answers the id", async () => {
    const driven = harness();
    const result = await invoke(mediaCreate, context(person, driven), upload);

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("expected the upload to succeed");

    const [row] = driven.rows.all();
    expect(row).toMatchObject({
      id: result.id,
      uploadedByUserId: person.type === "user" ? person.userId : "",
      organizationId: person.organizationId,
      contentType: "image/png",
      byteSize: pngBytes().byteLength,
      storageKey: result.id,
    });

    const stored = await driven.storage.read(result.id);
    expect(stored?.contentType).toBe("image/png");
    expect(new Uint8Array(await new Response(stored?.body).arrayBuffer())).toEqual(
      new Uint8Array(pngBytes()),
    );
  });

  it("refuses a declared type outside the list, and stores nothing", async () => {
    const driven = harness();
    const result = await invoke(mediaCreate, context(person, driven), {
      ...upload,
      contentType: "text/plain",
    });

    expect(result).toMatchObject({ ok: false, code: "unsupported-type" });
    expect(driven.rows.all()).toHaveLength(0);
  });

  it("refuses a workspace in another organization as not found", async () => {
    const driven = harness();
    const result = await invoke(mediaCreate, context(outsider, driven), {
      ...upload,
      workspaceId: workspace.id,
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(driven.rows.all()).toHaveLength(0);
  });

  it("refuses an archived workspace as read-only", async () => {
    const driven = harness();
    const result = await invoke(mediaCreate, context(person, driven), {
      ...upload,
      workspaceId: archived.id,
    });

    expect(result).toMatchObject({ ok: false, code: "read-only" });
    expect(driven.rows.all()).toHaveLength(0);
  });

  it("answers unavailable without a store, and writes no row", async () => {
    const unconfigured: MediaStoragePort = {
      put: () =>
        Promise.reject(
          new MediaStorageError("not-configured", "This deployment does not store media."),
        ),
      read: () =>
        Promise.reject(
          new MediaStorageError("not-configured", "This deployment does not store media."),
        ),
      remove: () =>
        Promise.reject(
          new MediaStorageError("not-configured", "This deployment does not store media."),
        ),
    };

    const driven = harness(unconfigured);
    const result = await invoke(mediaCreate, context(person, driven), upload);

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
    expect(driven.rows.all()).toHaveLength(0);
  });

  it("removes the object when the row insert fails, so a retry leaves one copy", async () => {
    const driven = harness();
    const failing: MediaRowStore = {
      ...driven.rows,
      insert: () => Promise.reject(new Error("the insert failed")),
    };

    const result = await mediaCreate.call.invoke(
      { ...context(person, driven), mediaRows: failing },
      upload,
    );

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
    expect(driven.rows.all()).toHaveLength(0);
    await expect(
      invoke(mediaRead, context(person, driven), { id: "no-row" }),
    ).resolves.toMatchObject({ ok: false, code: "not-found" });
  });

  it("lets nobody but a person upload", async () => {
    const driven = harness();
    const result = await invoke(mediaCreate, context(agent, driven), upload);

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("media_read", () => {
  async function uploaded(): Promise<{ id: string; driven: Harness }> {
    const driven = harness();
    const result = await invoke(mediaCreate, context(person, driven), upload);
    if (!result.ok) throw new Error("expected the upload to succeed");

    return { id: result.id, driven };
  }

  it("returns the bytes and the row's type to its organization", async () => {
    const { id, driven } = await uploaded();

    const result = await invoke(mediaRead, context(teammate, driven), { id });

    expect(result).toMatchObject({ ok: true, contentType: "image/png" });
    if (!result.ok) throw new Error("expected the read to succeed");
    expect(new Uint8Array(await new Response(result.body).arrayBuffer())).toEqual(
      new Uint8Array(pngBytes()),
    );
  });

  it("answers another organization's id as not found", async () => {
    const { id, driven } = await uploaded();

    await expect(invoke(mediaRead, context(outsider, driven), { id })).resolves.toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("answers a row whose object is gone as not found, not unavailable", async () => {
    const { id, driven } = await uploaded();
    await driven.storage.remove(id);

    await expect(invoke(mediaRead, context(person, driven), { id })).resolves.toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("answers an unconfigured deployment as unavailable", async () => {
    const { id, driven } = await uploaded();
    const unconfigured: MediaStoragePort = {
      ...driven.storage,
      read: () =>
        Promise.reject(
          new MediaStorageError("not-configured", "This deployment does not store media."),
        ),
    };

    await expect(
      invoke(mediaRead, { ...context(person, driven), media: unconfigured }, { id }),
    ).resolves.toMatchObject({ ok: false, code: "unavailable" });
  });

  it("lets the agent read an image its organization holds", async () => {
    const { id, driven } = await uploaded();

    await expect(invoke(mediaRead, context(agent, driven), { id })).resolves.toMatchObject({
      ok: true,
    });
  });
});

describe("media_delete", () => {
  async function uploaded(): Promise<{ id: string; driven: Harness }> {
    const driven = harness();
    const result = await invoke(mediaCreate, context(person, driven), upload);
    if (!result.ok) throw new Error("expected the upload to succeed");

    return { id: result.id, driven };
  }

  it("removes the object and the row for its uploader", async () => {
    const { id, driven } = await uploaded();

    const result = await invoke(mediaDelete, context(person, driven), { id });

    expect(result).toMatchObject({ ok: true });
    expect(driven.rows.all()).toHaveLength(0);
    await expect(driven.storage.read(id)).resolves.toBeNull();
    await expect(invoke(mediaRead, context(person, driven), { id })).resolves.toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it("answers a teammate's delete as not found", async () => {
    const { id, driven } = await uploaded();

    await expect(invoke(mediaDelete, context(teammate, driven), { id })).resolves.toMatchObject({
      ok: false,
      code: "not-found",
    });
    expect(driven.rows.all()).toHaveLength(1);
  });

  it("answers the agent's delete as forbidden", async () => {
    const { id, driven } = await uploaded();

    await expect(invoke(mediaDelete, context(agent, driven), { id })).resolves.toMatchObject({
      ok: false,
      code: "forbidden",
    });
  });
});
