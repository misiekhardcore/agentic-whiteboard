import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import {
  bumpCanvasRoomRevision,
  ensureCanvasRoomStateTable,
  hasCanvasActionApplied,
  markCanvasActionRevoked,
  readCanvasRoomState,
  recordCanvasActionApplied,
  recordCanvasActionPending,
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

  it("bumps the revision once per action and returns the new one", () => {
    const { db } = open();
    readCanvasRoomState(db, "room-1");

    expect(bumpCanvasRoomRevision(db, "room-1")).toBe(2);
    expect(bumpCanvasRoomRevision(db, "room-1")).toBe(3);
    expect(readCanvasRoomState(db, "room-1").revision).toBe(3);
  });

  it("records an applied action and answers whether it is applied", () => {
    const { db } = open();

    recordCanvasActionApplied(db, "room-1", "call-1", 2);

    expect(hasCanvasActionApplied(db, "room-1", "call-1")).toBe(true);
    expect(hasCanvasActionApplied(db, "room-1", "call-2")).toBe(false);
    expect(readCanvasRoomState(db, "room-1").applied).toEqual({ "call-1": 2 });
  });

  it("holds an action as pending until it is acked", () => {
    const { db } = open();

    recordCanvasActionPending(db, "room-1", "call-1");

    expect(hasCanvasActionApplied(db, "room-1", "call-1")).toBe(false);
    expect(readCanvasRoomState(db, "room-1").applied).toEqual({ "call-1": 0 });
  });

  it("marks the room revoked and keeps it across a reopen", () => {
    const first = open();
    markCanvasActionRevoked(first.db, "room-1");
    bumpCanvasRoomRevision(first.db, "room-1");
    recordCanvasActionApplied(first.db, "room-1", "call-1", 2);
    first.db.close();

    const reopened = new DatabaseSync(first.path);
    ensureCanvasRoomStateTable(reopened);

    expect(readCanvasRoomState(reopened, "room-1")).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: true,
    });
    reopened.close();
  });
});
