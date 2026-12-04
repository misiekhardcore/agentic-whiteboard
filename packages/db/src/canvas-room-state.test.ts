import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import {
  ensureCanvasRoomStateTable,
  readCanvasRoomState,
  updateCanvasRoomState,
  writeCanvasRoomState,
} from "./canvas-room-state";

const directories: string[] = [];

function open(): { db: DatabaseSync; path: string } {
  const directory = mkdtempSync(join(tmpdir(), "canvas-state-"));
  directories.push(directory);
  const path = join(directory, "room.db");
  const db = new DatabaseSync(path);
  ensureCanvasRoomStateTable(db);
  return { db, path };
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("the canvas room state", () => {
  it("starts at revision 1 with nothing applied and nothing revoked", () => {
    const { db } = open();

    expect(readCanvasRoomState(db, "room-1")).toEqual({
      revision: 1,
      applied: {},
      revoked: false,
    });
  });

  it("keeps the revision, the applied actions and the revoke flag across a reopen", () => {
    const first = open();
    writeCanvasRoomState(first.db, "room-1", {
      revision: 3,
      applied: { "call-1": 2, "call-2": 0 },
      revoked: true,
    });
    first.db.close();

    const reopened = new DatabaseSync(first.path);
    expect(readCanvasRoomState(reopened, "room-1")).toEqual({
      revision: 3,
      applied: { "call-1": 2, "call-2": 0 },
      revoked: true,
    });
    reopened.close();
  });

  it("writes the state a change returns, and nothing when it throws", () => {
    const { db } = open();

    expect(
      updateCanvasRoomState(db, "room-1", (state) => ({ ...state, revision: state.revision + 1 })),
    ).toEqual({ revision: 2, applied: {}, revoked: false });
    expect(readCanvasRoomState(db, "room-1").revision).toBe(2);

    expect(() =>
      updateCanvasRoomState(db, "room-1", () => {
        throw new Error("stale action");
      }),
    ).toThrow("stale action");
    expect(readCanvasRoomState(db, "room-1").revision).toBe(2);
  });

  it("falls back to nothing applied and not revoked for a row it cannot read", () => {
    const { db } = open();
    db.prepare(
      "INSERT INTO canvas_room_state (room_id, revision, applied_json, revoked_json) VALUES (?, ?, ?, ?)",
    ).run("room-2", 4, "not json", "not json");

    expect(readCanvasRoomState(db, "room-2")).toEqual({ revision: 4, applied: {}, revoked: false });
  });
});
