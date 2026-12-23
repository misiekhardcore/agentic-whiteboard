import type { AuditChange, ChangeAnnouncement } from "@v2/contracts";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { recordChange } from "./audit-store";
import { createChangeOutbox, recordAnnouncement } from "./change-outbox";
import type { ChangeOutboxStore } from "./change-outbox";
import { createDatabase } from "./database";
import { createPostgresRoomLeaseStore } from "./room-lease";
import type { RoomLeaseStore } from "./room-lease";
import { docRoom } from "./schema";

export type { ChangeOutboxStore, PendingAnnouncement } from "./change-outbox";
export type { LeaseClaim, RoomLeaseStore } from "./room-lease";

export type DocRoomDatabase = NodePgDatabase<Record<string, unknown>>;

export type DocSnapshot = {
  exists: boolean;
  state: Uint8Array | null;
};

export type DocWorkspaceTarget = {
  workspaceId: string;
  organizationId: string;
};

export type DocSnapshotStore = {
  load(roomId: string): Promise<DocSnapshot>;
  ensure(roomId: string): Promise<void>;
  save(roomId: string, state: Uint8Array): Promise<void>;
  saveWithChanges(
    roomId: string,
    state: Uint8Array,
    changes: readonly AuditChange[],
    announcement?: ChangeAnnouncement,
  ): Promise<void>;
  workspaceOf(roomId: string): Promise<DocWorkspaceTarget | null>;
};

export type DocRoomStores = {
  snapshots: DocSnapshotStore;
  leases: RoomLeaseStore;
  outbox: ChangeOutboxStore;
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

    async saveWithChanges(roomId, state, changes, announcement) {
      await database.transaction(async (tx) => {
        await saveSnapshot(tx, roomId, state);
        for (const change of changes) await recordChange(tx, change);
        if (announcement !== undefined) await recordAnnouncement(tx, announcement);
      });
    },

    async workspaceOf(roomId) {
      const result = await database.execute<{ workspace_id: string; organization_id: string }>(sql`
        select "id" as "workspace_id", "organization_id"
        from "workspace"
        where "doc_room_id" = ${roomId}
        limit 1
      `);
      const row = result.rows.at(0);

      return row === undefined
        ? null
        : { workspaceId: row.workspace_id, organizationId: row.organization_id };
    },
  };
}

export function docRoomStores(database: DocRoomDatabase): DocRoomStores {
  return {
    snapshots: createSnapshotStore(database),
    leases: createPostgresRoomLeaseStore({ db: database }),
    outbox: createChangeOutbox(database),
  };
}

export function createDocRoom(url: string): DocRoomStores & { close: () => Promise<void> } {
  const { database, pool } = createDatabase(url);

  return {
    ...docRoomStores(database),
    close: () => pool.end(),
  };
}
