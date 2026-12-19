import type { LlmUsageEvent, LlmUsageEventInput, LlmUsageStores } from "@v2/db";

export function memoryUsage() {
  const events: LlmUsageEvent[] = [];

  const store: LlmUsageStores = {
    append: (input: LlmUsageEventInput) => {
      events.push({
        id: `event-${events.length + 1}`,
        organizationId: input.organizationId,
        memberId: input.memberId,
        conversationId: input.conversationId,
        runId: input.runId,
        messageId: input.messageId,
        useCase: input.useCase,
        provider: input.provider,
        model: input.model,
        modelSource: input.modelSource,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        cachedTokens: input.cachedTokens,
        latencyMs: input.latencyMs,
        status: input.status,
        errorReason: input.errorReason,
        createdAt: input.createdAt ?? new Date(),
      });
      return Promise.resolve();
    },
    list: (filter = {}) =>
      Promise.resolve(
        events.filter(
          (event) =>
            filter.organizationId === undefined || event.organizationId === filter.organizationId,
        ),
      ),
  };

  return { store, events };
}
