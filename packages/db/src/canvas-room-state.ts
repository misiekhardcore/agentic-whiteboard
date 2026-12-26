import type { DatabaseSync } from "node:sqlite";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type CanvasRoomState = {
  revision: number;
  applied: Record<string, number>;
  revoked: boolean;
};

export type CanvasRoomApply = {
  actionId: string;
  mode: "server" | "client";
};

export type CanvasRoomStateStore = {
  read(): Promise<CanvasRoomState>;
  apply(input: CanvasRoomApply): Promise<CanvasRoomState>;
  ack(input: { actionId: string; revision: number }): Promise<CanvasRoomState | null>;
  revoke(revoked: boolean): Promise<CanvasRoomState>;
};

const DEFAULT_STATE: CanvasRoomState = { revision: 1, applied: {}, revoked: false };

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

function readState(db: DatabaseSync, roomId: string): CanvasRoomState {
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

function writeState(db: DatabaseSync, roomId: string, state: CanvasRoomState): void {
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

export function createSqliteCanvasRoomStateStore(
  db: DatabaseSync,
  roomId: string,
): CanvasRoomStateStore {
  function record(state: CanvasRoomState): CanvasRoomState {
    writeState(db, roomId, state);
    return state;
  }

  return {
    read() {
      return Promise.resolve(readState(db, roomId));
    },

    apply({ actionId, mode }) {
      const state = readState(db, roomId);
      if (mode === "client") {
        return Promise.resolve(record({ ...state, applied: { ...state.applied, [actionId]: 0 } }));
      }

      const revision = state.revision + 1;
      return Promise.resolve(
        record({
          ...state,
          revision,
          applied: { ...state.applied, [actionId]: revision },
        }),
      );
    },

    ack({ actionId, revision }) {
      const state = readState(db, roomId);
      if (state.applied[actionId] !== 0 || revision !== state.revision + 1) {
        return Promise.resolve(null);
      }

      return Promise.resolve(
        record({
          ...state,
          revision,
          applied: { ...state.applied, [actionId]: revision },
        }),
      );
    },

    revoke(revoked) {
      return Promise.resolve(record({ ...readState(db, roomId), revoked }));
    },
  };
}

export type CanvasRoomStateDatabase = NodePgDatabase<Record<string, unknown>>;

export function createPostgresCanvasRoomStateStore({
  db,
  roomId,
}: {
  db: CanvasRoomStateDatabase;
  roomId: string;
}): CanvasRoomStateStore {
  async function read(): Promise<CanvasRoomState> {
    const result = await db.execute<{
      revision: number;
      applied_json: string;
      revoked: boolean;
    }>(sql`
      SELECT "revision", "applied_json", "revoked"
      FROM "canvas_room_state"
      WHERE "room_id" = ${roomId}
      LIMIT 1
    `);
    const row = result.rows.at(0);

    if (row === undefined) return { ...DEFAULT_STATE, applied: {} };

    return {
      revision: typeof row.revision === "number" ? row.revision : DEFAULT_STATE.revision,
      applied: readApplied(row.applied_json),
      revoked: row.revoked === true,
    };
  }

  async function write(state: CanvasRoomState): Promise<CanvasRoomState> {
    await db.execute(sql`
      INSERT INTO "canvas_room_state" ("room_id", "revision", "applied_json", "revoked")
      VALUES (${roomId}, ${state.revision}, ${JSON.stringify(state.applied)}, ${state.revoked})
      ON CONFLICT ("room_id") DO UPDATE SET
        "revision" = excluded."revision",
        "applied_json" = excluded."applied_json",
        "revoked" = excluded."revoked"
    `);
    return state;
  }

  return {
    async read() {
      return read();
    },

    async apply({ actionId, mode }) {
      const state = await read();
      if (mode === "client") {
        return write({ ...state, applied: { ...state.applied, [actionId]: 0 } });
      }

      const revision = state.revision + 1;
      return write({
        ...state,
        revision,
        applied: { ...state.applied, [actionId]: revision },
      });
    },

    async ack({ actionId, revision }) {
      const state = await read();
      if (state.applied[actionId] !== 0 || revision !== state.revision + 1) return null;

      return write({
        ...state,
        revision,
        applied: { ...state.applied, [actionId]: revision },
      });
    },

    async revoke(revoked) {
      return write({ ...(await read()), revoked });
    },
  };
}
