import type { DatabaseSync } from "node:sqlite";

/**
 * The canvas room's bookkeeping, in the room's own SQLite file beside the
 * lease: the revision an action produced, which actions were applied, and
 * whether the room was revoked. Content stays in tldraw's records; this table
 * never holds a shape.
 */

export type CanvasRoomStateRecord = {
  revision: number;
  /** Action id -> the revision it produced; `0` means handed to a board. */
  applied: Record<string, number>;
  revoked: boolean;
};

const DEFAULT_STATE: CanvasRoomStateRecord = { revision: 1, applied: {}, revoked: false };

export function ensureCanvasRoomStateTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS canvas_room_state (
      room_id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      applied_json TEXT NOT NULL,
      revoked_json TEXT NOT NULL
    );
  `);
}

function readApplied(value: unknown): Record<string, number> {
  if (typeof value !== "string") return {};

  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};

    const applied: Record<string, number> = {};
    for (const [actionId, revision] of Object.entries(parsed)) {
      if (typeof revision === "number") applied[actionId] = revision;
    }
    return applied;
  } catch {
    return {};
  }
}

function writeState(db: DatabaseSync, roomId: string, state: CanvasRoomStateRecord): void {
  db.prepare(
    `INSERT INTO canvas_room_state (room_id, revision, applied_json, revoked_json)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(room_id) DO UPDATE SET
       revision = excluded.revision,
       applied_json = excluded.applied_json,
       revoked_json = excluded.revoked_json`,
  ).run(
    roomId,
    state.revision,
    JSON.stringify(state.applied),
    JSON.stringify({ revoked: state.revoked }),
  );
}

export function readCanvasRoomState(db: DatabaseSync, roomId: string): CanvasRoomStateRecord {
  ensureCanvasRoomStateTable(db);
  const row = db
    .prepare("SELECT revision, applied_json, revoked_json FROM canvas_room_state WHERE room_id = ?")
    .get(roomId) as
    { revision?: unknown; applied_json?: unknown; revoked_json?: unknown } | undefined;

  if (row === undefined) return { ...DEFAULT_STATE, applied: {} };

  const revoked = (() => {
    try {
      const parsed = JSON.parse(String(row.revoked_json)) as unknown;
      return (
        typeof parsed === "object" &&
        parsed !== null &&
        (parsed as { revoked?: unknown }).revoked === true
      );
    } catch {
      return false;
    }
  })();

  return {
    revision: typeof row.revision === "number" ? row.revision : DEFAULT_STATE.revision,
    applied: readApplied(row.applied_json),
    revoked,
  };
}

export function bumpCanvasRoomRevision(db: DatabaseSync, roomId: string): number {
  const state = readCanvasRoomState(db, roomId);
  const revision = state.revision + 1;
  writeState(db, roomId, { ...state, revision });
  return revision;
}

export function recordCanvasActionPending(
  db: DatabaseSync,
  roomId: string,
  actionId: string,
): void {
  const state = readCanvasRoomState(db, roomId);
  writeState(db, roomId, { ...state, applied: { ...state.applied, [actionId]: 0 } });
}

export function recordCanvasActionApplied(
  db: DatabaseSync,
  roomId: string,
  actionId: string,
  revision: number,
): void {
  const state = readCanvasRoomState(db, roomId);
  writeState(db, roomId, { ...state, applied: { ...state.applied, [actionId]: revision } });
}

export function hasCanvasActionApplied(
  db: DatabaseSync,
  roomId: string,
  actionId: string,
): boolean {
  return (readCanvasRoomState(db, roomId).applied[actionId] ?? 0) > 0;
}

export function markCanvasActionRevoked(db: DatabaseSync, roomId: string): void {
  const state = readCanvasRoomState(db, roomId);
  writeState(db, roomId, { ...state, revoked: true });
}
