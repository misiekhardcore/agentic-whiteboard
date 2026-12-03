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

function readRevoked(value: unknown): boolean {
  try {
    const parsed = JSON.parse(String(value)) as { revoked?: unknown } | null;
    return parsed !== null && typeof parsed === "object" && parsed.revoked === true;
  } catch {
    return false;
  }
}

/** Writes the whole row: the owner reads it, changes it and writes it back. */
export function writeCanvasRoomState(
  db: DatabaseSync,
  roomId: string,
  state: CanvasRoomStateRecord,
): void {
  ensureCanvasRoomStateTable(db);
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

/**
 * The owner's only way to change the row: it reads the state, lets the owner
 * change it and writes the result back, so no caller can write a stale copy.
 * A change that throws (a stale ack, say) writes nothing.
 */
export function updateCanvasRoomState(
  db: DatabaseSync,
  roomId: string,
  change: (state: CanvasRoomStateRecord) => CanvasRoomStateRecord,
): CanvasRoomStateRecord {
  const next = change(readCanvasRoomState(db, roomId));
  writeCanvasRoomState(db, roomId, next);
  return next;
}

export function readCanvasRoomState(db: DatabaseSync, roomId: string): CanvasRoomStateRecord {
  ensureCanvasRoomStateTable(db);
  const row = db
    .prepare("SELECT revision, applied_json, revoked_json FROM canvas_room_state WHERE room_id = ?")
    .get(roomId) as
    { revision?: unknown; applied_json?: unknown; revoked_json?: unknown } | undefined;

  if (row === undefined) return { ...DEFAULT_STATE, applied: {} };

  return {
    revision: typeof row.revision === "number" ? row.revision : DEFAULT_STATE.revision,
    applied: readApplied(row.applied_json),
    revoked: readRevoked(row.revoked_json),
  };
}
