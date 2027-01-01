import { randomUUID } from "node:crypto";

import type { LlmUsageStatus, ModelProvider, ModelSource, SecretUseCase } from "@v2/contracts";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { llmUsageEvent } from "./schema";

export type LlmUsageDatabase = NodePgDatabase<Record<string, unknown>>;

export type LlmUsageEventInput = {
  organizationId: string;
  memberId: string;
  conversationId: string;
  runId: string | null;
  messageId: string | null;
  useCase: SecretUseCase;
  provider: ModelProvider;
  model: string;
  modelSource: ModelSource;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  latencyMs: number;
  status: LlmUsageStatus;
  errorReason: string | null;
  createdAt?: Date;
};

export type LlmUsageEvent = Omit<LlmUsageEventInput, "createdAt"> & {
  id: string;
  createdAt: Date;
};

export type LlmUsageStores = {
  append(event: LlmUsageEventInput): Promise<void>;
  list(filter?: { organizationId?: string }): Promise<LlmUsageEvent[]>;
};

export type LlmUsageStore = LlmUsageStores & {
  close(): Promise<void>;
};

export function usageStores(database: LlmUsageDatabase): LlmUsageStores {
  return {
    async append(event) {
      await database.insert(llmUsageEvent).values({
        ...event,
        id: randomUUID(),
        createdAt: event.createdAt ?? new Date(),
      });
    },

    list(filter = {}) {
      return database
        .select()
        .from(llmUsageEvent)
        .where(
          filter.organizationId === undefined
            ? undefined
            : eq(llmUsageEvent.organizationId, filter.organizationId),
        )
        .orderBy(desc(llmUsageEvent.createdAt), desc(llmUsageEvent.id));
    },
  };
}

export function createUsageStore(source: DatabaseSource): LlmUsageStore {
  const { database, pool } = resolveDatabase(source);

  return { ...usageStores(database), close: () => pool.end() };
}
