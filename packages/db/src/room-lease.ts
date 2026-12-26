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

