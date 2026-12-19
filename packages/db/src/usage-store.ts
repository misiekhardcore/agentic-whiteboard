import { randomUUID } from "node:crypto";

import type { LlmUsageStatus, ModelProvider, ModelSource, SecretUseCase } from "@v2/contracts";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { llmUsageEvent } from "./schema";
import type { LlmUsageEventRow } from "./schema";

export type LlmUsageDatabase = NodePgDatabase<Record<string, never>>;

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

export type LlmUsageEvent = {
  id: string;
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
  createdAt: Date;
};

export type LlmUsageStores = {
  append(event: LlmUsageEventInput): Promise<void>;
  list(filter?: { organizationId?: string }): Promise<LlmUsageEvent[]>;
};

export type LlmUsageStore = LlmUsageStores & {
  close(): Promise<void>;
};

function recordOf(row: LlmUsageEventRow): LlmUsageEvent {
  return {
    id: row.id,
    organizationId: row.organizationId,
    memberId: row.memberId,
    conversationId: row.conversationId,
    runId: row.runId,
    messageId: row.messageId,
    useCase: row.useCase,
    provider: row.provider,
    model: row.model,
    modelSource: row.modelSource,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cachedTokens: row.cachedTokens,
    latencyMs: row.latencyMs,
    status: row.status,
    errorReason: row.errorReason,
    createdAt: row.createdAt,
  };
}

export function usageStores(database: LlmUsageDatabase): LlmUsageStores {
  return {
    async append(event) {
      await database.insert(llmUsageEvent).values({
        id: randomUUID(),
        organizationId: event.organizationId,
        memberId: event.memberId,
        conversationId: event.conversationId,
        runId: event.runId,
        messageId: event.messageId,
        useCase: event.useCase,
        provider: event.provider,
        model: event.model,
        modelSource: event.modelSource,
        inputTokens: event.inputTokens,
        outputTokens: event.outputTokens,
        cachedTokens: event.cachedTokens,
        latencyMs: event.latencyMs,
        status: event.status,
        errorReason: event.errorReason,
        ...(event.createdAt === undefined ? {} : { createdAt: event.createdAt }),
      });
    },

    async list(filter = {}) {
      const query = database.select().from(llmUsageEvent).orderBy(desc(llmUsageEvent.createdAt));

      if (filter.organizationId === undefined) {
        const rows = await query;
        return rows.map(recordOf);
      }

      const rows = await database
        .select()
        .from(llmUsageEvent)
        .where(eq(llmUsageEvent.organizationId, filter.organizationId))
        .orderBy(desc(llmUsageEvent.createdAt));
      return rows.map(recordOf);
    },
  };
}

export const llmUsageStores = usageStores;

export function createUsageStore(source: DatabaseSource): LlmUsageStore {
  const { database, pool } = resolveDatabase(source);

  return { ...usageStores(database), close: () => pool.end() };
}

export const createLlmUsageStore = createUsageStore;
