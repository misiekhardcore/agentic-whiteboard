import type { LlmUsageEvent, LlmUsageEventInput, LlmUsageStores } from "@v2/db";

export function memoryUsage() {
  const events: LlmUsageEvent[] = [];

  const store: LlmUsageStores = {
    append: (input: LlmUsageEventInput) => {
      events.push({
        ...input,
        id: `event-${events.length + 1}`,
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
