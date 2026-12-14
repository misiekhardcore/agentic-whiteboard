import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { createSqliteCanvasRoomStateStore, ensureCanvasRoomStateTable } from "./canvas-room-state";

const directories: string[] = [];

function openStore(roomId = "room-1") {
  const directory = mkdtempSync(join(tmpdir(), "canvas-state-"));
  directories.push(directory);
  const path = join(directory, "room.db");
  const db = new DatabaseSync(path);
  ensureCanvasRoomStateTable(db);

  return { db, path, store: createSqliteCanvasRoomStateStore(db, roomId) };
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("the canvas room state store", () => {
  it("starts a room at revision 1 with nothing applied and nothing revoked", () => {
    const { store } = openStore();

    expect(store.read()).toEqual({ revision: 1, applied: {}, revoked: false });
  });

  it("advances the revision and records the action when it applies one", () => {
    const { store } = openStore();

    expect(store.apply({ actionId: "call-1", mode: "server" })).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: false,
    });
    expect(store.read()).toEqual({ revision: 2, applied: { "call-1": 2 }, revoked: false });
  });

  it("parks a client action at revision zero until the board acks it", () => {
    const { store } = openStore();

    expect(store.apply({ actionId: "call-1", mode: "client" })).toEqual({
      revision: 1,
      applied: { "call-1": 0 },
      revoked: false,
    });

    expect(store.ack({ actionId: "call-1", revision: 2 })).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: false,
    });
  });

  it("refuses an ack for a stale revision or an action that is not waiting", () => {
    const { store } = openStore();
    store.apply({ actionId: "call-1", mode: "client" });

    expect(store.ack({ actionId: "call-1", revision: 3 })).toBeNull();
    expect(store.ack({ actionId: "call-2", revision: 2 })).toBeNull();
    expect(store.read()).toEqual({ revision: 1, applied: { "call-1": 0 }, revoked: false });
  });

  it("records revoke and restore", () => {
    const { store } = openStore();

    expect(store.revoke(true).revoked).toBe(true);
    expect(store.read().revoked).toBe(true);
    expect(store.revoke(false).revoked).toBe(false);
    expect(store.read().revoked).toBe(false);
  });

  it("keeps the revision, the applied actions and the revoke flag across a reopen", () => {
    const first = openStore();
    first.store.apply({ actionId: "call-1", mode: "server" });
    first.store.apply({ actionId: "call-2", mode: "client" });
    first.store.revoke(true);
    first.db.close();

    const reopened = new DatabaseSync(first.path);
    const store = createSqliteCanvasRoomStateStore(reopened, "room-1");
    expect(store.read()).toEqual({
      revision: 2,
      applied: { "call-1": 2, "call-2": 0 },
      revoked: true,
    });
    reopened.close();
  });

  it("falls back to nothing applied and not revoked for a row it cannot read", () => {
    const { db, store } = openStore("room-2");
    db.prepare(
      "INSERT INTO canvas_room_state (room_id, revision, applied_json, revoked_json) VALUES (?, ?, ?, ?)",
    ).run("room-2", 4, "not json", "not json");

    expect(store.read()).toEqual({ revision: 4, applied: {}, revoked: false });
  });
});
