import { randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { chatQueueItem, chatThread } from "./schema";
import type { ChatQueueItemRow } from "./schema";

export type QueueDatabase = NodePgDatabase<Record<string, never>>;

export type QueueItem = {
  id: string;
  threadId: string;
  text: string;
  position: number;
  createdAt: Date;
};

export type QueueView = {
  paused: boolean;
  items: QueueItem[];
};

export type AddQueueItemResult =
  | { state: "added"; item: QueueItem }
  | { state: "limit-reached"; count: number }
  | { state: "missing" };

export type QueueStore = {
  read(threadId: string): Promise<QueueView | null>;
  add(input: {
    id?: string;
    threadId: string;
    text: string;
    limit: number;
  }): Promise<AddQueueItemResult>;
  edit(input: { threadId: string; itemId: string; text: string }): Promise<QueueItem | null>;
  remove(input: { threadId: string; itemId: string }): Promise<boolean>;
  reorder(input: { threadId: string; ids: readonly string[] }): Promise<QueueItem[] | null>;
  sendNow(input: { threadId: string; itemId: string }): Promise<QueueItem | null>;
  setPaused(input: { threadId: string; paused: boolean }): Promise<boolean>;
  clear(threadId: string): Promise<void>;
};

export type QueueStores = QueueStore & {
  close(): Promise<void>;
};

function asItem(row: ChatQueueItemRow): QueueItem {
  return {
    id: row.id,
    threadId: row.threadId,
    text: row.text,
    position: row.position,
    createdAt: row.createdAt,
  };
}

function itemsOf(
  database: QueueDatabase | Parameters<Parameters<QueueDatabase["transaction"]>[0]>[0],
  threadId: string,
): Promise<ChatQueueItemRow[]> {
  return database
    .select()
    .from(chatQueueItem)
    .where(eq(chatQueueItem.threadId, threadId))
    .orderBy(asc(chatQueueItem.position), asc(chatQueueItem.id));
}

export function queueStores(database: QueueDatabase): QueueStore {
  return {
    async read(threadId) {
      const threads = await database
        .select({ paused: chatThread.queuePaused })
        .from(chatThread)
        .where(eq(chatThread.id, threadId))
        .limit(1);
      const thread = threads.at(0);
      if (thread === undefined) return null;

      const rows = await itemsOf(database, threadId);
      return { paused: thread.paused, items: rows.map(asItem) };
    },

    async add({ id = randomUUID(), threadId, text, limit }) {
      return database.transaction(async (tx) => {
        const threads = await tx
          .select({ id: chatThread.id })
          .from(chatThread)
          .where(eq(chatThread.id, threadId))
          .for("update")
          .limit(1);
        if (threads.length === 0) return { state: "missing" };

        const rows = await itemsOf(tx, threadId);
        if (rows.length >= limit) return { state: "limit-reached", count: rows.length };

        const last = rows.at(-1);
        const position = last === undefined ? 0 : last.position + 1;
        const inserted = await tx
          .insert(chatQueueItem)
          .values({ id, threadId, position, text, createdAt: new Date() })
          .returning();

        const row = inserted.at(0);
        if (row === undefined) throw new Error("The queued prompt was not written.");
        return { state: "added", item: asItem(row) };
      });
    },

    async edit({ threadId, itemId, text }) {
      const updated = await database
        .update(chatQueueItem)
        .set({ text })
        .where(and(eq(chatQueueItem.threadId, threadId), eq(chatQueueItem.id, itemId)))
        .returning();

      const row = updated.at(0);
      return row === undefined ? null : asItem(row);
    },

    async remove({ threadId, itemId }) {
      return database.transaction(async (tx) => {
        const removed = await tx
          .delete(chatQueueItem)
          .where(and(eq(chatQueueItem.threadId, threadId), eq(chatQueueItem.id, itemId)))
          .returning({ id: chatQueueItem.id });
        if (removed.length === 0) return false;

        const remaining = await itemsOf(tx, threadId);
        if (remaining.length === 0) {
          await tx
            .update(chatThread)
            .set({ queuePaused: false })
            .where(eq(chatThread.id, threadId));
        }

        return true;
      });
    },

    async reorder({ threadId, ids }) {
      return database.transaction(async (tx) => {
        const threads = await tx
          .select({ id: chatThread.id })
          .from(chatThread)
          .where(eq(chatThread.id, threadId))
          .for("update")
          .limit(1);
        if (threads.length === 0) return null;

        const rows = await itemsOf(tx, threadId);
        const current = rows.map((row) => row.id);
        if (current.length !== ids.length) return null;
        if (new Set(ids).size !== ids.length) return null;
        if (!ids.every((id) => current.includes(id))) return null;

        for (const [index, id] of ids.entries()) {
          await tx.update(chatQueueItem).set({ position: index }).where(eq(chatQueueItem.id, id));
        }

        const ordered = await itemsOf(tx, threadId);
        return ordered.map(asItem);
      });
    },

    async sendNow({ threadId, itemId }) {
      return database.transaction(async (tx) => {
        const rows = await itemsOf(tx, threadId);
        const target = rows.find((row) => row.id === itemId);
        if (target === undefined) return null;

        const first = rows.at(0);
        const position = first === undefined ? 0 : Math.min(...rows.map((row) => row.position)) - 1;
        const updated = await tx
          .update(chatQueueItem)
          .set({ position })
          .where(and(eq(chatQueueItem.threadId, threadId), eq(chatQueueItem.id, itemId)))
          .returning();

        const row = updated.at(0);
        return row === undefined ? null : asItem(row);
      });
    },

    async setPaused({ threadId, paused }) {
      const updated = await database
        .update(chatThread)
        .set({ queuePaused: paused })
        .where(eq(chatThread.id, threadId))
        .returning({ id: chatThread.id });

      return updated.length > 0;
    },

    async clear(threadId) {
      await database.delete(chatQueueItem).where(eq(chatQueueItem.threadId, threadId));
    },
  };
}

export function createQueueStore(source: DatabaseSource): QueueStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = queueStores(database);

  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
