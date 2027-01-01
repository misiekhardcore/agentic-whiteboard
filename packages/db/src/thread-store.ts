import { randomUUID } from "node:crypto";

import { DEFAULT_CHAT_TITLE } from "@v2/contracts";
import type { ChatThreadContext, ChatThreadSummary } from "@v2/contracts";
import { and, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { chatQueueItem, chatThread, member, workspace } from "./schema";
import type { ChatThreadRow } from "./schema";

export type ThreadDatabase = NodePgDatabase<Record<string, unknown>>;

export type ThreadRecord = Omit<ChatThreadRow, "queuePaused"> & { workspaceName: string | null };

export type ThreadPage = {
  threads: ChatThreadSummary[];
  nextCursor: string | null;
  total: number;
};

export type ThreadStore = {
  findById(id: string): Promise<ThreadRecord | null>;
  listForMember(input: {
    memberId: string;
    includeArchived: boolean;
    limit: number;
    cursor?: string;
  }): Promise<ThreadPage>;
  create(input: {
    id?: string;
    memberId: string;
    workspaceId: string | null;
    title?: string;
    branchedFromId?: string | null;
    branchedFromMessageId?: string | null;
  }): Promise<ThreadRecord>;
  rename(id: string, title: string): Promise<ThreadRecord>;
  setArchived(input: {
    id: string;
    archived: boolean;
    deletedAt: Date | null;
  }): Promise<ThreadRecord>;
  touch(id: string, now?: Date): Promise<void>;
  nameFromFirstMessage(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
  expired(now: Date): Promise<ThreadRecord[]>;
};

export type ThreadStores = ThreadStore & {
  close(): Promise<void>;
};

const threadColumns = {
  id: chatThread.id,
  memberId: chatThread.memberId,
  workspaceId: chatThread.workspaceId,
  workspaceName: workspace.name,
  title: chatThread.title,
  branchedFromId: chatThread.branchedFromId,
  branchedFromMessageId: chatThread.branchedFromMessageId,
  archivedAt: chatThread.archivedAt,
  deletedAt: chatThread.deletedAt,
  createdAt: chatThread.createdAt,
  updatedAt: chatThread.updatedAt,
};

function asRecord(row: ThreadRecord): ThreadRecord {
  return row;
}

function cursorOf(thread: ChatThreadSummary): string {
  return `${thread.lastActivityAt}|${thread.id}`;
}

function startAfter(threads: readonly ChatThreadSummary[], cursor: string): number | null {
  const separator = cursor.indexOf("|");
  if (separator <= 0 || separator === cursor.length - 1) return null;

  const at = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(Date.parse(at))) return null;

  const exact = threads.findIndex((one) => one.id === id && one.lastActivityAt === at);
  if (exact !== -1) return exact + 1;

  const next = threads.findIndex((one) => Date.parse(one.lastActivityAt) < Date.parse(at));
  return next === -1 ? null : next;
}

function contextOf(
  workspaceId: string | null,
  workspaceName: string | null,
): ChatThreadContext | null {
  return workspaceId === null ? null : { workspaceId, workspaceName };
}

export function threadStores(database: ThreadDatabase): ThreadStore {
  const threadFrom = () =>
    database
      .select(threadColumns)
      .from(chatThread)
      .innerJoin(member, eq(member.id, chatThread.memberId))
      .leftJoin(
        workspace,
        and(
          eq(workspace.id, chatThread.workspaceId),
          eq(workspace.organizationId, member.organizationId),
        ),
      );

  async function read(id: string): Promise<ThreadRecord | null> {
    const rows = await threadFrom().where(eq(chatThread.id, id)).limit(1);

    const row = rows.at(0);
    return row === undefined ? null : asRecord(row);
  }

  return {
    findById: read,

    async listForMember({ memberId, includeArchived, limit, cursor }) {
      const rows = await threadFrom()
        .where(
          and(
            eq(chatThread.memberId, memberId),
            includeArchived ? undefined : isNull(chatThread.archivedAt),
          ),
        )
        .orderBy(desc(chatThread.updatedAt), desc(chatThread.id));

      const threads = rows.map((row) => ({
        id: row.id,
        title: row.title,
        context: contextOf(row.workspaceId, row.workspaceName),
        lastActivityAt: row.updatedAt.toISOString(),
        archivedAt: row.archivedAt?.toISOString() ?? null,
        branchedFrom:
          row.branchedFromId === null || row.branchedFromMessageId === null
            ? null
            : { threadId: row.branchedFromId, messageId: row.branchedFromMessageId },
      }));

      const start = cursor === undefined ? 0 : startAfter(threads, cursor);
      if (start === null) return { threads: [], nextCursor: null, total: threads.length };

      const page = threads.slice(start, start + limit);
      const last = page.at(-1);

      return {
        threads: page,
        nextCursor: last === undefined || start + limit >= threads.length ? null : cursorOf(last),
        total: threads.length,
      };
    },

    async create({
      id = randomUUID(),
      memberId,
      workspaceId,
      title = DEFAULT_CHAT_TITLE,
      branchedFromId = null,
      branchedFromMessageId = null,
    }) {
      const now = new Date();
      const inserted = await database
        .insert(chatThread)
        .values({
          id,
          memberId,
          workspaceId,
          title,
          branchedFromId,
          branchedFromMessageId,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: chatThread.id });

      const createdId = inserted.at(0)?.id;
      if (createdId === undefined) throw new Error("The chat thread was not written.");

      const created = await read(createdId);
      if (created === null) throw new Error("The chat thread was not written.");
      return created;
    },

    async rename(id, title) {
      await database.update(chatThread).set({ title }).where(eq(chatThread.id, id));

      const renamed = await read(id);
      if (renamed === null) throw new Error(`No chat thread has the id ${id}.`);
      return renamed;
    },

    async setArchived({ id, archived, deletedAt }) {
      await database.transaction(async (tx) => {
        await tx
          .update(chatThread)
          .set({
            archivedAt: archived ? new Date() : null,
            deletedAt: archived ? deletedAt : null,
          })
          .where(eq(chatThread.id, id));

        if (archived) await tx.delete(chatQueueItem).where(eq(chatQueueItem.threadId, id));
      });

      const archivedThread = await read(id);
      if (archivedThread === null) throw new Error(`No chat thread has the id ${id}.`);
      return archivedThread;
    },

    async touch(id, now = new Date()) {
      await database.update(chatThread).set({ updatedAt: now }).where(eq(chatThread.id, id));
    },

    async nameFromFirstMessage(id, title) {
      await database
        .update(chatThread)
        .set({ title })
        .where(and(eq(chatThread.id, id), eq(chatThread.title, DEFAULT_CHAT_TITLE)));
    },

    async remove(id) {
      await database.delete(chatThread).where(eq(chatThread.id, id));
    },

    async expired(now) {
      const rows = await threadFrom()
        .where(and(isNotNull(chatThread.deletedAt), lt(chatThread.deletedAt, now)))
        .orderBy(chatThread.deletedAt);

      return rows.map(asRecord);
    },
  };
}

export function createThreadStore(source: DatabaseSource): ThreadStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = threadStores(database);

  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
