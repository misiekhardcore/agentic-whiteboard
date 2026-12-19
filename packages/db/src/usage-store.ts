import { randomUUID } from "node:crypto";

import type { LlmUsageStatus, ModelProvider, ModelSource, SecretUseCase } from "@v2/contracts";
import { and, desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { llmUsageEvent } from "./schema";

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

    list(filter = {}) {
      return database
        .select()
        .from(llmUsageEvent)
        .where(
          and(
            filter.organizationId === undefined
              ? undefined
              : eq(llmUsageEvent.organizationId, filter.organizationId),
          ),
        )
        .orderBy(desc(llmUsageEvent.createdAt), desc(llmUsageEvent.id));
    },
  };
}

export function createUsageStore(source: DatabaseSource): LlmUsageStore {
  const { database, pool } = resolveDatabase(source);

  return { ...usageStores(database), close: () => pool.end() };
}
