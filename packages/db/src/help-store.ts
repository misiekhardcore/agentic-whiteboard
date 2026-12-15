import { and, asc, desc, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { helpChunk, helpIndexRecord } from "./schema";

export type HelpDatabase = NodePgDatabase<Record<string, never>>;

export type HelpRecordUpdate = {
  groupIds?: (string | null)[];
  timeAtLeast?: number;
};

export type HelpRecordListOptions = {
  before?: number;
  after?: number;
  groupIds?: (string | null)[];
  limit?: number;
};

export type HelpChunkInput = {
  id: string;
  content: string;
  embedding: number[];
  embeddingModel: string;
  title: string;
  heading: string;
  anchor: string;
  url: string;
};

export type HelpChunkMatch = {
  id: string;
  content: string;
  embeddingModel: string;
  title: string;
  heading: string;
  anchor: string;
  url: string;
  score: number;
};

export type HelpStores = {
  now(): Promise<number>;
  upsertRecords(keys: string[], options: HelpRecordUpdate): Promise<void>;
  existingRecords(keys: string[]): Promise<boolean[]>;
  listRecordKeys(options: HelpRecordListOptions): Promise<string[]>;
  deleteRecords(keys: string[]): Promise<void>;
  addChunks(rows: readonly HelpChunkInput[]): Promise<void>;
  deleteChunks(ids: readonly string[]): Promise<void>;
  searchChunks(input: {
    embedding: number[];
    limit: number;
    floor: number;
  }): Promise<HelpChunkMatch[]>;
  truncate(): Promise<void>;
};

export type HelpStore = HelpStores & {
  close(): Promise<void>;
};

function groupCondition(groupIds: readonly (string | null)[]) {
  const named = groupIds.filter((groupId): groupId is string => groupId !== null);
  const hasNull = groupIds.some((groupId) => groupId === null);
  const namedCondition = named.length === 0 ? undefined : inArray(helpIndexRecord.groupId, named);
  const nullCondition = hasNull ? isNull(helpIndexRecord.groupId) : undefined;

  if (namedCondition !== undefined && nullCondition !== undefined) {
    return or(namedCondition, nullCondition);
  }
  return namedCondition ?? nullCondition;
}

export function helpStores(database: HelpDatabase): HelpStores {
  return {
    async now() {
      const result = await database.execute(
        sql`select extract(epoch from now())::double precision as now`,
      );
      const row = (result.rows as { now: number | string }[]).at(0);
      return Number(row?.now ?? Date.now() / 1000);
    },

    async upsertRecords(keys, options) {
      if (keys.length === 0) return;

      const groupIds = options.groupIds ?? keys.map(() => null);
      if (groupIds.length !== keys.length) {
        throw new Error("The record manager needs one group id per key.");
      }

      const timeAtLeast = options.timeAtLeast ?? 0;
      await database
        .insert(helpIndexRecord)
        .values(
          keys.map((key, index) => ({
            uuid: key,
            groupId: groupIds[index] ?? null,
            updatedAt: timeAtLeast,
          })),
        )
        .onConflictDoUpdate({
          target: helpIndexRecord.uuid,
          set: {
            groupId: sql`excluded.group_id`,
            updatedAt: sql`greatest(${helpIndexRecord.updatedAt}, excluded.updated_at, extract(epoch from now())::double precision)`,
          },
        });
    },

    async existingRecords(keys) {
      if (keys.length === 0) return [];

      const rows = await database
        .select({ uuid: helpIndexRecord.uuid })
        .from(helpIndexRecord)
        .where(inArray(helpIndexRecord.uuid, keys));
      const found = new Set(rows.map((row) => row.uuid));

      return keys.map((key) => found.has(key));
    },

    async listRecordKeys(options) {
      const conditions = [];
      if (options.before !== undefined) {
        conditions.push(lt(helpIndexRecord.updatedAt, options.before));
      }
      if (options.after !== undefined) {
        conditions.push(gt(helpIndexRecord.updatedAt, options.after));
      }
      if (options.groupIds !== undefined) {
        const condition = groupCondition(options.groupIds);
        if (condition !== undefined) conditions.push(condition);
      }

      const query = database
        .select({ uuid: helpIndexRecord.uuid })
        .from(helpIndexRecord)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        .orderBy(asc(helpIndexRecord.updatedAt), asc(helpIndexRecord.uuid));

      const rows = options.limit === undefined ? await query : await query.limit(options.limit);

      return rows.map((row) => row.uuid);
    },

    async deleteRecords(keys) {
      if (keys.length === 0) return;
      await database.delete(helpIndexRecord).where(inArray(helpIndexRecord.uuid, keys));
    },

    async addChunks(rows) {
      if (rows.length === 0) return;

      await database
        .insert(helpChunk)
        .values(
          rows.map((row) => ({
            id: row.id,
            content: row.content,
            embedding: row.embedding,
            embeddingModel: row.embeddingModel,
            title: row.title,
            heading: row.heading,
            anchor: row.anchor,
            url: row.url,
          })),
        )
        .onConflictDoUpdate({
          target: helpChunk.id,
          set: {
            content: sql`excluded.content`,
            embedding: sql`excluded.embedding`,
            embeddingModel: sql`excluded.embedding_model`,
            title: sql`excluded.title`,
            heading: sql`excluded.heading`,
            anchor: sql`excluded.anchor`,
            url: sql`excluded.url`,
          },
        });
    },

    async deleteChunks(ids) {
      if (ids.length === 0) return;
      await database.delete(helpChunk).where(inArray(helpChunk.id, ids));
    },

    async searchChunks({ embedding, limit, floor }) {
      if (embedding.length === 0 || limit <= 0) return [];

      const queryArray = sql`array[${sql.join(
        embedding.map((value) => sql`${value}`),
        sql`, `,
      )}]::real[]`;

      const similarity = sql<number>`(
        (
          select coalesce(sum(pair.left_value * pair.right_value), 0)
          from unnest(${helpChunk.embedding}, ${queryArray}) as pair(left_value, right_value)
        ) / nullif(
          sqrt((select coalesce(sum(value * value), 0) from unnest(${helpChunk.embedding}) as value)) *
          sqrt((select coalesce(sum(value * value), 0) from unnest(${queryArray}) as value)),
          0
        )
      )`;

      const rows = await database
        .select({
          id: helpChunk.id,
          content: helpChunk.content,
          embeddingModel: helpChunk.embeddingModel,
          title: helpChunk.title,
          heading: helpChunk.heading,
          anchor: helpChunk.anchor,
          url: helpChunk.url,
          score: similarity,
        })
        .from(helpChunk)
        .orderBy(desc(similarity))
        .limit(limit);

      return rows
        .map((row) => ({ ...row, score: Number(row.score ?? 0) }))
        .filter((row) => row.score >= floor);
    },

    async truncate() {
      await database.transaction(async (transaction) => {
        await transaction.delete(helpChunk);
        await transaction.delete(helpIndexRecord);
      });
    },
  };
}

export function createHelpStore(source: DatabaseSource): HelpStore {
  const { database, pool } = resolveDatabase(source);
  return {
    ...helpStores(database),
    close: () => pool.end(),
  };
}
