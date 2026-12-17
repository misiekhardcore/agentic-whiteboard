import type { ModelProvider } from "@v2/contracts";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { modelConfig } from "./schema";

export type ModelConfigDatabase = NodePgDatabase<Record<string, never>>;

export type ModelConfigRecord = {
  organizationId: string;
  provider: ModelProvider;
  baseUrl: string | null;
  modelName: string;
  keyCiphertext: string;
  keyMask: string;
  updatedByUserId: string;
  updatedAt: Date;
  lastFailureReason: string | null;
  lastFailedAt: Date | null;
};

export type ModelConfigFailure = {
  organizationId: string;
  reason: string;
  at: Date;
};

export type ModelConfigStores = {
  find(organizationId: string): Promise<ModelConfigRecord | null>;
  save(record: ModelConfigRecord): Promise<void>;
  recordFailure(input: ModelConfigFailure): Promise<void>;
};

export type ModelConfigStore = ModelConfigStores & {
  close(): Promise<void>;
};

export function modelConfigStores(database: ModelConfigDatabase): ModelConfigStores {
  return {
    async find(organizationId) {
      const rows = await database
        .select()
        .from(modelConfig)
        .where(eq(modelConfig.organizationId, organizationId))
        .limit(1);
      return rows.at(0) ?? null;
    },

    async save(record) {
      await database
        .insert(modelConfig)
        .values(record)
        .onConflictDoUpdate({
          target: modelConfig.organizationId,
          set: {
            provider: record.provider,
            baseUrl: record.baseUrl,
            modelName: record.modelName,
            keyCiphertext: record.keyCiphertext,
            keyMask: record.keyMask,
            updatedByUserId: record.updatedByUserId,
            updatedAt: record.updatedAt,
            lastFailureReason: record.lastFailureReason,
            lastFailedAt: record.lastFailedAt,
          },
        });
    },

    async recordFailure({ organizationId, reason, at }) {
      await database
        .update(modelConfig)
        .set({ lastFailureReason: reason, lastFailedAt: at })
        .where(eq(modelConfig.organizationId, organizationId));
    },
  };
}

export function createModelConfigStore(source: DatabaseSource): ModelConfigStore {
  const { database, pool } = resolveDatabase(source);

  return { ...modelConfigStores(database), close: () => pool.end() };
}
