import { randomUUID } from "node:crypto";

import type { ChangeAnnouncement } from "@v2/contracts";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type ChangeOutboxDatabase = NodePgDatabase<Record<string, unknown>>;

export type PendingAnnouncement = {
  id: string;
  surface: string;
  transactionId: string;
  topic: string;
  keys: string[];
  at: string;
};

export type ChangeOutboxStore = {
  pending(limit: number): Promise<PendingAnnouncement[]>;
  acknowledge(id: string): Promise<void>;
};

export async function recordAnnouncement(
  executor: Pick<ChangeOutboxDatabase, "execute">,
  announcement: ChangeAnnouncement,
): Promise<void> {
  await executor.execute(sql`
    insert into "change_outbox" ("id", "surface", "transaction_id", "topic", "keys")
    values (
      ${randomUUID()},
      ${announcement.surface},
      ${announcement.transactionId},
      ${announcement.topic},
      ${JSON.stringify(announcement.keys)}::jsonb
    )
    on conflict ("surface", "transaction_id") do nothing
  `);
}

export function createChangeOutbox(database: ChangeOutboxDatabase): ChangeOutboxStore {
  return {
    async pending(limit) {
      const result = await database.execute<{
        id: string;
        surface: string;
        transaction_id: string;
        topic: string;
        keys: string[];
        created_at: Date | string;
      }>(sql`
        select "id", "surface", "transaction_id", "topic", "keys", "created_at"
        from "change_outbox"
        where "delivered_at" is null
        order by "created_at" asc, "id" asc
        limit ${limit}
      `);

      return result.rows.map((row) => ({
        id: row.id,
        surface: row.surface,
        transactionId: row.transaction_id,
        topic: row.topic,
        keys: row.keys,
        at: new Date(row.created_at).toISOString(),
      }));
    },

    async acknowledge(id) {
      await database.execute(sql`
        update "change_outbox"
        set "delivered_at" = now()
        where "id" = ${id} and "delivered_at" is null
      `);
    },
  };
}
