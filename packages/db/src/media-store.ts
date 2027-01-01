import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { media } from "./schema";
import type { MediaRow } from "./schema";

export type MediaDatabase = NodePgDatabase<Record<string, unknown>>;

export type NewMediaRow = {
  id: string;
  uploadedByUserId: string;
  organizationId: string;
  contentType: string;
  byteSize: number;
  storageKey: string;
};

export type MediaStores = {
  findById(id: string): Promise<MediaRow | null>;
  insert(row: NewMediaRow): Promise<void>;
  remove(id: string): Promise<void>;
};

export type MediaStore = MediaStores & {
  close(): Promise<void>;
};

export function mediaStores(database: MediaDatabase): MediaStores {
  return {
    async findById(id) {
      const rows = await database.select().from(media).where(eq(media.id, id)).limit(1);
      return rows.at(0) ?? null;
    },

    async insert(row) {
      await database.insert(media).values(row);
    },

    async remove(id) {
      await database.delete(media).where(eq(media.id, id));
    },
  };
}

export function createMediaStore(source: DatabaseSource): MediaStore {
  const { database, pool } = resolveDatabase(source);

  return { ...mediaStores(database), close: () => pool.end() };
}
