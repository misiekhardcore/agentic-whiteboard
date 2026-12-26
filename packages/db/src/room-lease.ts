import type { DatabaseSync } from "node:sqlite";

import type { Outcome } from "@v2/contracts";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type LeaseClaim = Outcome<Record<string, unknown>, { holder: string | null }>;

export type RoomLeaseStore = {
  acquire(input: { roomId: string; holder: string; ttlSeconds: number }): Promise<LeaseClaim>;
  renew(input: { roomId: string; holder: string; ttlSeconds: number }): Promise<Outcome>;
  release(input: { roomId: string; holder: string }): Promise<void>;
};

type LeaseDatabase = NodePgDatabase<Record<string, unknown>>;

export function createPostgresRoomLeaseStore({
  db,
  table = "doc_room_lease",
}: {
  db: LeaseDatabase;
  table?: string;
}): RoomLeaseStore {
  const tableName = sql.raw(`"${table}"`);

  return {
    async acquire({ roomId, holder, ttlSeconds }) {
      const claimed = await db.execute<{ holder: string }>(sql`
        INSERT INTO ${tableName} ("room_id", "holder", "expires_at")
        VALUES (${roomId}, ${holder}, now() + (${ttlSeconds}::int * interval '1 second'))
        ON CONFLICT ("room_id") DO UPDATE
          SET "holder" = excluded."holder",
              "expires_at" = excluded."expires_at"
          WHERE ${tableName}."holder" = excluded."holder"
             OR ${tableName}."expires_at" <= now()
        RETURNING "holder"
      `);

      if (claimed.rows.length > 0) return { ok: true };

      const current = await db.execute<{ holder: string }>(sql`
        SELECT "holder" FROM ${tableName} WHERE "room_id" = ${roomId} LIMIT 1
      `);

      return { ok: false, holder: current.rows.at(0)?.holder ?? null };
    },

    async renew({ roomId, holder, ttlSeconds }) {
      const renewed = await db.execute<{ room_id: string }>(sql`
        UPDATE ${tableName}
        SET "expires_at" = now() + (${ttlSeconds}::int * interval '1 second')
        WHERE "room_id" = ${roomId}
          AND "holder" = ${holder}
          AND "expires_at" > now()
        RETURNING "room_id"
      `);

      return renewed.rows.length > 0 ? { ok: true } : { ok: false };
    },

    async release({ roomId, holder }) {
      await db.execute(sql`
        DELETE FROM ${tableName}
        WHERE "room_id" = ${roomId} AND "holder" = ${holder}
      `);
    },
  };
}

export function createSqliteRoomLeaseStore({
  db,
  now = Date.now,
}: {
  db: DatabaseSync;
  now?: () => number;
}): RoomLeaseStore {
  db.exec(`
    CREATE TABLE IF NOT EXISTS canvas_room_lease (
      room_id TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  return {
    acquire({ roomId, holder, ttlSeconds }) {
      const at = now();
      db.prepare(
        `INSERT INTO canvas_room_lease (room_id, holder, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(room_id) DO UPDATE
           SET holder = excluded.holder,
               expires_at = excluded.expires_at
           WHERE canvas_room_lease.holder = excluded.holder
              OR canvas_room_lease.expires_at <= ?`,
      ).run(roomId, holder, at + ttlSeconds * 1000, at);

      const current = sqliteLeaseHolder(db, roomId);

      return Promise.resolve(current === holder ? { ok: true } : { ok: false, holder: current });
    },

    renew({ roomId, holder, ttlSeconds }) {
      const at = now();
      const result = db
        .prepare(
          `UPDATE canvas_room_lease
           SET expires_at = ?
           WHERE room_id = ? AND holder = ? AND expires_at > ?`,
        )
        .run(at + ttlSeconds * 1000, roomId, holder, at);

      return Promise.resolve(Number(result.changes) > 0 ? { ok: true } : { ok: false });
    },

    release({ roomId, holder }) {
      db.prepare("DELETE FROM canvas_room_lease WHERE room_id = ? AND holder = ?").run(
        roomId,
        holder,
      );
      return Promise.resolve();
    },
  };
}

function sqliteLeaseHolder(db: DatabaseSync, roomId: string): string | null {
  const row = db.prepare("SELECT holder FROM canvas_room_lease WHERE room_id = ?").get(roomId) as
    { holder?: string } | undefined;

  return row?.holder ?? null;
}
