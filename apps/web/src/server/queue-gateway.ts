import type { ChatQueueItemRecord, ChatQueueRecord, ChatQueueStore } from "@v2/capabilities";
import { createQueueStore } from "@v2/db";
import type { QueueItem, QueueStore } from "@v2/db";

import { databaseHandle } from "./database";

let store: QueueStore | null = null;

function queueStore(): QueueStore {
  store ??= createQueueStore(databaseHandle);
  return store;
}

function itemOf(item: QueueItem): ChatQueueItemRecord {
  return {
    id: item.id,
    threadId: item.threadId,
    text: item.text,
    position: item.position,
    createdAt: item.createdAt.toISOString(),
  };
}

export function queueGateway(): ChatQueueStore {
  return {
    async read(threadId): Promise<ChatQueueRecord | null> {
      const queue = await queueStore().read(threadId);
      if (queue === null) return null;

      return { paused: queue.paused, items: queue.items.map(itemOf) };
    },

    async add(input) {
      const added = await queueStore().add(input);
      if (added.state === "added") return { state: "added", item: itemOf(added.item) };
      return added;
    },

    async edit(input) {
      const item = await queueStore().edit(input);
      return item === null ? null : itemOf(item);
    },

    remove: (input) => queueStore().remove(input),

    async reorder(input) {
      const items = await queueStore().reorder(input);
      return items === null ? null : items.map(itemOf);
    },

    async sendNow(input) {
      const item = await queueStore().sendNow(input);
      return item === null ? null : itemOf(item);
    },

    setPaused: (input) => queueStore().setPaused(input),
    clear: (threadId) => queueStore().clear(threadId),
  };
}
