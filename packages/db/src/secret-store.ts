import type { ModelProvider, SecretUseCase } from "@v2/contracts";
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { organizationSecret } from "./schema";
import type { OrganizationSecretRow } from "./schema";

export type SecretDatabase = NodePgDatabase<Record<string, unknown>>;

export type OrganizationSecretRecord = {
  organizationId: string;
  useCase: SecretUseCase;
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

export type SecretFailure = {
  organizationId: string;
  useCase: SecretUseCase;
  reason: string;
  at: Date;
};

export type SecretStores = {
  find(organizationId: string): Promise<OrganizationSecretRecord[]>;
  findOne(input: {
    organizationId: string;
    useCase: SecretUseCase;
  }): Promise<OrganizationSecretRecord | null>;
  save(record: OrganizationSecretRecord): Promise<void>;
  recordFailure(input: SecretFailure): Promise<void>;
};

export type SecretStore = SecretStores & {
  close(): Promise<void>;
};

function recordOf(row: OrganizationSecretRow): OrganizationSecretRecord {
  return {
    organizationId: row.organizationId,
    useCase: row.useCase,
    provider: row.provider,
    baseUrl: row.baseUrl,
    modelName: row.modelName,
    keyCiphertext: row.keyCiphertext,
    keyMask: row.keyMask,
    updatedByUserId: row.updatedByUserId,
    updatedAt: row.updatedAt,
    lastFailureReason: row.lastFailureReason,
    lastFailedAt: row.lastFailedAt,
  };
}

export function secretStores(database: SecretDatabase): SecretStores {
  return {
    async find(organizationId) {
      const rows = await database
        .select()
        .from(organizationSecret)
        .where(eq(organizationSecret.organizationId, organizationId));
      return rows.map(recordOf);
    },

    async findOne({ organizationId, useCase }) {
      const rows = await database
        .select()
        .from(organizationSecret)
        .where(
          and(
            eq(organizationSecret.organizationId, organizationId),
            eq(organizationSecret.useCase, useCase),
          ),
        )
        .limit(1);
      const row = rows.at(0);
      return row === undefined ? null : recordOf(row);
    },

    async save(record) {
      await database
        .insert(organizationSecret)
        .values(record)
        .onConflictDoUpdate({
          target: [organizationSecret.organizationId, organizationSecret.useCase],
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

    async recordFailure({ organizationId, useCase, reason, at }) {
      await database
        .update(organizationSecret)
        .set({ lastFailureReason: reason, lastFailedAt: at })
        .where(
          and(
            eq(organizationSecret.organizationId, organizationId),
            eq(organizationSecret.useCase, useCase),
          ),
        );
    },
  };
}

export function createSecretStore(source: DatabaseSource): SecretStore {
  const { database, pool } = resolveDatabase(source);

  return { ...secretStores(database), close: () => pool.end() };
}
