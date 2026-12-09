import type { AuditChange } from "@v2/contracts";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordChange } from "./audit-store";
import { createDatabase } from "./database";
import { docRoom } from "./schema";

export type DocRoomDatabase = NodePgDatabase<Record<string, never>>;

export type DocSnapshot = {
  exists: boolean;
  state: Uint8Array | null;
};

export type DocWorkspaceTarget = {
  workspaceId: string;
  accountId: string;
};

export type DocSnapshotStore = {
  load(roomId: string): Promise<DocSnapshot>;
  ensure(roomId: string): Promise<void>;
  save(roomId: string, state: Uint8Array): Promise<void>;
  saveWithChanges(
    roomId: string,
    state: Uint8Array,
    changes: readonly AuditChange[],
  ): Promise<void>;
  workspaceOf(roomId: string): Promise<DocWorkspaceTarget | null>;
};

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

export type DocRoomStores = {
  snapshots: DocSnapshotStore;
  leases: RoomLeaseStore;
};

export async function ensureDocRoom(
  database: Pick<DocRoomDatabase, "execute">,
  roomId: string,
): Promise<void> {
  await database.execute(sql`
    insert into "doc_room" ("room_id")
    values (${roomId})
    on conflict ("room_id") do nothing
  `);
}

async function saveSnapshot(
  executor: Pick<DocRoomDatabase, "execute">,
  roomId: string,
  state: Uint8Array,
): Promise<void> {
  const encoded = Buffer.from(state).toString("base64");
  await executor.execute(sql`
    insert into "doc_room" ("room_id", "yjs_state")
    values (${roomId}, decode(${encoded}, 'base64'))
    on conflict ("room_id") do update
      set "yjs_state" = excluded."yjs_state",
          "updated_at" = now()
  `);
}

function createSnapshotStore(database: DocRoomDatabase): DocSnapshotStore {
  return {
    async load(roomId) {
      const result = await database.execute<{ state: string | null }>(sql`
        select encode(${docRoom.yjsState}, 'base64') as "state"
        from "doc_room"
        where "room_id" = ${roomId}
        limit 1
      `);
      const row = result.rows.at(0);

      if (row === undefined) return { exists: false, state: null };

      return {
        exists: true,
        state: row.state === null ? null : Uint8Array.from(Buffer.from(row.state, "base64")),
      };
    },

    async ensure(roomId) {
      await ensureDocRoom(database, roomId);
    },

    async save(roomId, state) {
      await saveSnapshot(database, roomId, state);
    },

    async saveWithChanges(roomId, state, changes) {
      await database.transaction(async (tx) => {
        await saveSnapshot(tx, roomId, state);
        for (const change of changes) await recordChange(tx, change);
      });
    },

    async workspaceOf(roomId) {
      const result = await database.execute<{ workspace_id: string; account_id: string }>(sql`
        select "id" as "workspace_id", "account_id"
        from "workspace"
        where "doc_room_id" = ${roomId}
        limit 1
      `);
      const row = result.rows.at(0);

      return row === undefined
        ? null
        : { workspaceId: row.workspace_id, accountId: row.account_id };
    },
  };
}

function createLeaseStore(database: DocRoomDatabase): RoomLeaseStore {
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

export function docRoomStores(database: DocRoomDatabase): DocRoomStores {
  return {
    snapshots: createSnapshotStore(database),
    leases: createLeaseStore(database),
  };
}

export function createDocRoom(url: string): DocRoomStores & { close: () => Promise<void> } {
  const { database, pool } = createDatabase(url);

  return {
    ...docRoomStores(database),
    close: () => pool.end(),
  };
}
