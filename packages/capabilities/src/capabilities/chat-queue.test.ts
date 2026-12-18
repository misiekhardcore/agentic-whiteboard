import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import {
  addChatQueueItem,
  editChatQueueItem,
  invoke,
  listChatQueue,
  pauseChatQueue,
  removeChatQueueItem,
  reorderChatQueue,
  resumeChatQueue,
  sendChatQueueItemNow,
} from "../index";
import type {
  CapabilityContext,
  ChatQueueItemRecord,
  ChatQueueRecord,
  ChatQueueStore,
  ChatThreadReader,
  ChatThreadRecord,
} from "../index";

const ada: Actor = {
  type: "user",
  userId: "user-ada",
  organizationId: "org-1",
  memberId: "member-ada-org1",
};
const grace: Actor = {
  type: "user",
  userId: "user-grace",
  organizationId: "org-1",
  memberId: "member-grace-org1",
};
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-ada",
  memberId: "member-ada-org1",
};

const thread: ChatThreadRecord = {
  id: "thread-1",
  memberId: "member-ada-org1",
  workspaceId: null,
  workspaceName: null,
  title: "New chat",
  branchedFromId: null,
  branchedFromMessageId: null,
  archivedAt: null,
  deletedAt: null,
  updatedAt: "2026-12-18T10:00:00.000Z",
};

function queuePort(initial: ChatQueueItemRecord[] = [], paused = false) {
  const items = initial.map((item) => ({ ...item }));
  let isPaused = paused;
  let nextId = items.length + 1;
  let cleared = 0;

  const store: ChatQueueStore = {
    read: (threadId) => {
      if (threadId !== "thread-1") return Promise.resolve(null);
      const queue: ChatQueueRecord = {
        paused: isPaused,
        items: [...items].sort((a, b) => a.position - b.position),
      };
      return Promise.resolve(queue);
    },
    add: ({ threadId, text, limit }) => {
      if (threadId !== "thread-1") return Promise.resolve({ state: "missing" });
      if (items.length >= limit) {
        return Promise.resolve({ state: "limit-reached", count: items.length });
      }
      const item: ChatQueueItemRecord = {
        id: `q-${nextId++}`,
        threadId,
        text,
        position: items.length === 0 ? 0 : Math.max(...items.map((one) => one.position)) + 1,
        createdAt: "2026-12-18T10:00:00.000Z",
      };
      items.push(item);
      return Promise.resolve({ state: "added", item });
    },
    edit: ({ threadId, itemId, text }) => {
      const found = items.find((item) => item.threadId === threadId && item.id === itemId);
      if (found === undefined) return Promise.resolve(null);
      found.text = text;
      return Promise.resolve(found);
    },
    remove: ({ threadId, itemId }) => {
      const index = items.findIndex((item) => item.threadId === threadId && item.id === itemId);
      if (index === -1) return Promise.resolve(false);
      items.splice(index, 1);
      return Promise.resolve(true);
    },
    reorder: ({ threadId, ids }) => {
      if (threadId !== "thread-1") return Promise.resolve(null);
      const current = items.map((item) => item.id);
      if (ids.length !== current.length || new Set(ids).size !== ids.length) {
        return Promise.resolve(null);
      }
      if (!ids.every((id) => current.includes(id))) return Promise.resolve(null);
      for (const [index, id] of ids.entries()) {
        const item = items.find((one) => one.id === id);
        if (item !== undefined) item.position = index;
      }
      return Promise.resolve([...items].sort((a, b) => a.position - b.position));
    },
    sendNow: ({ threadId, itemId }) => {
      const found = items.find((item) => item.threadId === threadId && item.id === itemId);
      if (found === undefined) return Promise.resolve(null);
      found.position = Math.min(...items.map((one) => one.position)) - 1;
      return Promise.resolve(found);
    },
    setPaused: ({ threadId, paused: next }) => {
      if (threadId !== "thread-1") return Promise.resolve(false);
      isPaused = next;
      return Promise.resolve(true);
    },
    clear: (threadId) => {
      cleared += 1;
      const remaining = items.filter((item) => item.threadId !== threadId);
      items.splice(0, items.length, ...remaining);
      return Promise.resolve();
    },
  };

  return { store, items, cleared: () => cleared, paused: () => isPaused };
}

function threadsOf(): ChatThreadReader {
  return {
    findById: (id) => Promise.resolve(id === "thread-1" ? thread : null),
    list: () => Promise.reject(new Error("not used")),
    create: () => Promise.reject(new Error("not used")),
    fork: () => Promise.reject(new Error("not used")),
    rename: () => Promise.reject(new Error("not used")),
    setArchived: () => Promise.reject(new Error("not used")),
    remove: () => Promise.reject(new Error("not used")),
  };
}

function context(actor: Actor, queues: ChatQueueStore): CapabilityContext {
  return { actor, threads: threadsOf(), queues };
}

const queued: ChatQueueItemRecord[] = [
  {
    id: "q-1",
    threadId: "thread-1",
    text: "First",
    position: 0,
    createdAt: "2026-12-18T10:00:00.000Z",
  },
  {
    id: "q-2",
    threadId: "thread-1",
    text: "Second",
    position: 1,
    createdAt: "2026-12-18T10:01:00.000Z",
  },
];

describe("chat.queue.list", () => {
  it("reads the person's queue in order with its paused flag", async () => {
    const { store } = queuePort(queued, true);

    const result = await invoke(listChatQueue, context(ada, store), { threadId: "thread-1" });

    expect(result).toMatchObject({
      ok: true,
      paused: true,
      items: [
        { id: "q-1", text: "First" },
        { id: "q-2", text: "Second" },
      ],
    });
  });

  it("refuses another person's queue as not found", async () => {
    const { store } = queuePort(queued);

    const result = await invoke(listChatQueue, context(grace, store), { threadId: "thread-1" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("chat.queue.add", () => {
  it("adds a trimmed prompt and names the queue change key", async () => {
    const { store, items } = queuePort();
    const published: string[][] = [];

    const result = await invoke(
      { ...addChatQueueItem },
      {
        ...context(ada, store),
        publishChanges: (batches) => published.push(...batches.map((batch) => batch.keys)),
      },
      { threadId: "thread-1", text: "  Plan the launch  " },
    );

    expect(result).toMatchObject({ ok: true, item: { text: "Plan the launch" } });
    expect(items.map((item) => item.text)).toEqual(["Plan the launch"]);
    expect(addChatQueueItem.changes?.({ item: { id: "q-1" } as ChatQueueItemRecord })).toEqual([
      { key: "queue", scope: "person" },
    ]);
  });

  it("refuses an eleventh prompt and keeps the queue at ten", async () => {
    const full = Array.from({ length: 10 }, (_, index) => ({
      id: `q-${index + 1}`,
      threadId: "thread-1",
      text: `Prompt ${index + 1}`,
      position: index,
      createdAt: "2026-12-18T10:00:00.000Z",
    }));
    const { store, items } = queuePort(full);

    const result = await invoke(addChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      text: "Eleven",
    });

    expect(result).toMatchObject({ ok: false, code: "conflict" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("10");
    expect(items).toHaveLength(10);
  });

  it("refuses blank text and text over 32,000 characters", async () => {
    const { store } = queuePort();

    const blank = await invoke(addChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      text: "   ",
    });
    const tooLong = await invoke(addChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      text: "a".repeat(32_001),
    });

    expect(blank).toMatchObject({ ok: false, code: "invalid-input" });
    expect(tooLong).toMatchObject({ ok: false, code: "invalid-input" });
  });
});

describe("chat.queue edits, order and sending", () => {
  it("edits one prompt", async () => {
    const { store } = queuePort(queued);

    const result = await invoke(editChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      itemId: "q-1",
      text: "First, fixed",
    });

    expect(result).toMatchObject({ ok: true, item: { id: "q-1", text: "First, fixed" } });
  });

  it("refuses editing a prompt that is no longer queued", async () => {
    const { store } = queuePort(queued);

    const result = await invoke(editChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      itemId: "q-gone",
      text: "Fixed",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("removes one prompt", async () => {
    const { store, items } = queuePort(queued);

    const result = await invoke(removeChatQueueItem, context(ada, store), {
      threadId: "thread-1",
      itemId: "q-1",
    });

    expect(result).toMatchObject({ ok: true, itemId: "q-1" });
    expect(items.map((item) => item.id)).toEqual(["q-2"]);
  });

  it("reorders the queue only when every queued prompt is named once", async () => {
    const { store } = queuePort(queued);

    const reordered = await invoke(reorderChatQueue, context(ada, store), {
      threadId: "thread-1",
      ids: ["q-2", "q-1"],
    });
    const refused = await invoke(reorderChatQueue, context(ada, store), {
      threadId: "thread-1",
      ids: ["q-2"],
    });

    expect(reordered).toMatchObject({ ok: true, items: [{ id: "q-2" }, { id: "q-1" }] });
    expect(refused).toMatchObject({ ok: false, code: "conflict" });
  });

  it("moves the chosen prompt to the front for Send now", async () => {
    const { store, items } = queuePort(queued);

    const result = await invoke(sendChatQueueItemNow, context(ada, store), {
      threadId: "thread-1",
      itemId: "q-2",
    });

    expect(result).toMatchObject({ ok: true, item: { id: "q-2", text: "Second" } });
    expect([...items].sort((a, b) => a.position - b.position).map((item) => item.id)).toEqual([
      "q-2",
      "q-1",
    ]);
  });
});

describe("chat.queue resume and pause", () => {
  it("resumes a paused queue and pauses a running one", async () => {
    const { store, paused } = queuePort(queued, true);

    const resumed = await invoke(resumeChatQueue, context(ada, store), { threadId: "thread-1" });
    expect(resumed).toMatchObject({ ok: true, paused: false });
    expect(paused()).toBe(false);

    const pausedResult = await invoke(pauseChatQueue, context(ada, store), {
      threadId: "thread-1",
    });
    expect(pausedResult).toMatchObject({ ok: true, paused: true });
    expect(paused()).toBe(true);
  });
});

describe("the agent's access to the queue", () => {
  it("answers the agent instead of letting it read or change the queue", async () => {
    const { store } = queuePort(queued);

    const listed = await invoke(listChatQueue, context(agent, store), { threadId: "thread-1" });
    const added = await invoke(addChatQueueItem, context(agent, store), {
      threadId: "thread-1",
      text: "Hello",
    });

    expect(listed).toMatchObject({ ok: false, code: "forbidden" });
    expect(added).toMatchObject({ ok: false, code: "forbidden" });
  });
});
