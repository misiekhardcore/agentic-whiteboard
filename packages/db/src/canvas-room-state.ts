import { isRecord } from "@v2/contracts";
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

function readApplied(value: unknown): Record<string, number> {
  if (typeof value !== "string") return {};

  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return {};

    const applied: Record<string, number> = {};
    for (const [actionId, revision] of Object.entries(parsed)) {
      if (typeof revision === "number") applied[actionId] = revision;
    }
    return applied;
  } catch {
    return {};
  }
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
