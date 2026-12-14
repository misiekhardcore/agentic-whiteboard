import type { DatabaseSync } from "node:sqlite";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type LeaseClaim =
  | { ok: true }
  | {
      ok: false;
      holder: string | null;
    };

export type RoomLeaseStore = {
  acquire(input: { roomId: string; holder: string; ttlSeconds: number }): Promise<LeaseClaim>;
  renew(input: { roomId: string; holder: string; ttlSeconds: number }): Promise<boolean>;
  release(input: { roomId: string; holder: string }): Promise<void>;
};

type LeaseDatabase = NodePgDatabase<Record<string, never>>;

export function createPostgresRoomLeaseStore(database: LeaseDatabase): RoomLeaseStore {
  return {
    async acquire({ roomId, holder, ttlSeconds }) {
      const claimed = await database.execute<{ holder: string }>(sql`
        insert into "doc_room_lease" ("room_id", "holder", "expires_at")
        values (${roomId}, ${holder}, now() + (${ttlSeconds}::int * interval '1 second'))
        on conflict ("room_id") do update
          set "holder" = excluded."holder",
              "expires_at" = excluded."expires_at"
          where "doc_room_lease"."holder" = excluded."holder"
             or "doc_room_lease"."expires_at" <= now()
        returning "holder"
      `);

      if (claimed.rows.length > 0) return { ok: true };

      const current = await database.execute<{ holder: string }>(sql`
        select "holder" from "doc_room_lease" where "room_id" = ${roomId} limit 1
      `);

      return { ok: false, holder: current.rows.at(0)?.holder ?? null };
    },

    async renew({ roomId, holder, ttlSeconds }) {
      const renewed = await database.execute<{ room_id: string }>(sql`
        update "doc_room_lease"
        set "expires_at" = now() + (${ttlSeconds}::int * interval '1 second')
        where "room_id" = ${roomId}
          and "holder" = ${holder}
          and "expires_at" > now()
        returning "room_id"
      `);

      return renewed.rows.length > 0;
    },

    async release({ roomId, holder }) {
      await database.execute(sql`
        delete from "doc_room_lease"
        where "room_id" = ${roomId} and "holder" = ${holder}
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

      return Promise.resolve(Number(result.changes) > 0);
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
