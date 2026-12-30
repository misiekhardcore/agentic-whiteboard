import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { comment, commentThread } from "./schema";

export type CommentThreadDatabase = NodePgDatabase<Record<string, unknown>>;

export type CommentThreadRecord = {
  id: string;
  organizationId: string;
  workspaceId: string;
  surface: string;
  blockId: string | null;
  anchorStart: string | null;
  anchorEnd: string | null;
  shapeId: string | null;
  anchorX: number | null;
  anchorY: number | null;
  anchorQuote: string;
  resolvedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

export type CommentRecord = {
  id: string;
  threadId: string;
  authorUserId: string;
  body: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CommentThreadWithComments = CommentThreadRecord & { comments: CommentRecord[] };

export type NewCommentThread = {
  id?: string;
  organizationId: string;
  workspaceId: string;
  surface: string;
  blockId?: string | null;
  anchorStart?: string | null;
  anchorEnd?: string | null;
  shapeId?: string | null;
  anchorX?: number | null;
  anchorY?: number | null;
  anchorQuote: string;
  createdByUserId: string;
};

export type NewComment = {
  id?: string;
  threadId: string;
  authorUserId: string;
  body: string;
};

export type CommentThreadStore = {
  createThread(input: NewCommentThread): Promise<CommentThreadRecord>;
  findThread(id: string): Promise<CommentThreadRecord | null>;
  listWithComments(workspaceId: string, surface?: string): Promise<CommentThreadWithComments[]>;
  setResolved(id: string, resolved: boolean): Promise<CommentThreadRecord | null>;
  deleteThread(id: string): Promise<void>;
  addComment(input: NewComment): Promise<CommentRecord>;
  listComments(threadId: string): Promise<CommentRecord[]>;
  findComment(id: string): Promise<CommentRecord | null>;
  editComment(id: string, body: string): Promise<CommentRecord | null>;
  deleteComment(id: string): Promise<void>;
};

export type CommentThreadStores = CommentThreadStore & { close(): Promise<void> };

function toThread(row: typeof commentThread.$inferSelect): CommentThreadRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    workspaceId: row.workspaceId,
    surface: row.surface,
    blockId: row.blockId,
    anchorStart: row.anchorStart,
    anchorEnd: row.anchorEnd,
    shapeId: row.shapeId,
    anchorX: row.anchorX,
    anchorY: row.anchorY,
    anchorQuote: row.anchorQuote,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toComment(row: typeof comment.$inferSelect): CommentRecord {
  return {
    id: row.id,
    threadId: row.threadId,
    authorUserId: row.authorUserId,
    body: row.body,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function commentThreadStores(database: CommentThreadDatabase): CommentThreadStore {
  async function findThread(id: string): Promise<CommentThreadRecord | null> {
    const rows = await database
      .select()
      .from(commentThread)
      .where(eq(commentThread.id, id))
      .limit(1);
    const row = rows.at(0);
    return row === undefined ? null : toThread(row);
  }

  return {
    async createThread(input) {
      const now = new Date();
      const rows = await database
        .insert(commentThread)
        .values({
          id: input.id ?? randomUUID(),
          organizationId: input.organizationId,
          workspaceId: input.workspaceId,
          surface: input.surface,
          blockId: input.blockId ?? null,
          anchorStart: input.anchorStart ?? null,
          anchorEnd: input.anchorEnd ?? null,
          shapeId: input.shapeId ?? null,
          anchorX: input.anchorX ?? null,
          anchorY: input.anchorY ?? null,
          anchorQuote: input.anchorQuote,
          createdByUserId: input.createdByUserId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const row = rows.at(0);
      if (row === undefined) throw new Error("The comment thread was not written.");
      return toThread(row);
    },

    findThread,

    async listWithComments(workspaceId, surface) {
      const threadRows = await database
        .select()
        .from(commentThread)
        .where(
          surface === undefined
            ? eq(commentThread.workspaceId, workspaceId)
            : and(eq(commentThread.workspaceId, workspaceId), eq(commentThread.surface, surface)),
        );
      const threads = threadRows.map(toThread);
      const threadIds = threads.map((thread) => thread.id);
      if (threadIds.length === 0) return [];
      const commentRows = await database
        .select()
        .from(comment)
        .where(and(inArray(comment.threadId, threadIds), isNull(comment.deletedAt)));
      const commentsByThread = new Map<string, CommentRecord[]>();
      for (const row of commentRows) {
        const comments = commentsByThread.get(row.threadId) ?? [];
        comments.push(toComment(row));
        commentsByThread.set(row.threadId, comments);
      }
      return threads.map((thread) => ({
        ...thread,
        comments: commentsByThread.get(thread.id) ?? [],
      }));
    },

    async setResolved(id, resolved) {
      await database
        .update(commentThread)
        .set({ resolvedAt: resolved ? new Date() : null, updatedAt: new Date() })
        .where(eq(commentThread.id, id));
      return findThread(id);
    },

    async deleteThread(id) {
      await database.delete(commentThread).where(eq(commentThread.id, id));
    },

    async addComment(input) {
      const now = new Date();
      const rows = await database
        .insert(comment)
        .values({
          id: input.id ?? randomUUID(),
          threadId: input.threadId,
          authorUserId: input.authorUserId,
          body: input.body,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const row = rows.at(0);
      if (row === undefined) throw new Error("The comment was not written.");
      return toComment(row);
    },

    async listComments(threadId) {
      const rows = await database
        .select()
        .from(comment)
        .where(and(eq(comment.threadId, threadId), isNull(comment.deletedAt)));
      return rows.map(toComment);
    },

    async findComment(id) {
      const rows = await database.select().from(comment).where(eq(comment.id, id)).limit(1);
      const row = rows.at(0);
      return row === undefined ? null : toComment(row);
    },

    async editComment(id, body) {
      const rows = await database
        .update(comment)
        .set({ body, updatedAt: new Date() })
        .where(eq(comment.id, id))
        .returning();
      const row = rows.at(0);
      return row === undefined ? null : toComment(row);
    },

    async deleteComment(id) {
      await database.update(comment).set({ deletedAt: new Date() }).where(eq(comment.id, id));
    },
  };
}

export function createCommentThreadStore(source: DatabaseSource): CommentThreadStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = commentThreadStores(database);
  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
