import { beforeEach, describe, expect, it } from "vitest";

import { queueStores } from "./queue-store";
import type { QueueDatabase, QueueStore } from "./queue-store";
import { chatQueueItem, member, organization, user, workspace } from "./schema";
import { migrateTestDatabase, testClient } from "./test-support/database";
import { threadStores } from "./thread-store";
import type { ThreadStore } from "./thread-store";

let client: ReturnType<typeof testClient>;
let store: QueueStore;
let threads: ThreadStore;
let database: Awaited<ReturnType<typeof migrateTestDatabase>>;

beforeEach(async () => {
  client = testClient();
  database = await migrateTestDatabase(client);

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-grace", name: "Grace", email: "grace@example.com" },
  ]);
  await database
    .insert(organization)
    .values([{ id: "org-1", name: "Analytical", slug: "analytical" }]);
  await database
    .insert(member)
    .values([
      { id: "member-ada-org1", organizationId: "org-1", userId: "user-ada", role: "owner" },
    ]);
  await database
    .insert(workspace)
    .values([{ id: "ws-1", organizationId: "org-1", name: "Launch plan", docRoomId: "room-1" }]);

  store = queueStores(database as unknown as QueueDatabase);
  threads = threadStores(database as unknown as QueueDatabase);
});

async function openThread() {
  return threads.create({ memberId: "member-ada-org1", workspaceId: "ws-1" });
}

describe("the prompt queue store", () => {
  it("adds prompts in order and reads the thread as running by default", async () => {
    const thread = await openThread();

    const first = await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    const second = await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });

    expect(first).toMatchObject({ state: "added", item: { text: "First" } });
    expect(second).toMatchObject({ state: "added", item: { text: "Second" } });
    await expect(store.read(thread.id)).resolves.toMatchObject({
      paused: false,
      items: [
        { id: "q-1", text: "First" },
        { id: "q-2", text: "Second" },
      ],
    });
  });

  it("refuses an eleventh prompt and keeps the ten already queued", async () => {
    const thread = await openThread();
    for (let index = 0; index < 10; index += 1) {
      await store.add({ threadId: thread.id, text: `Prompt ${index}`, limit: 10 });
    }

    const eleventh = await store.add({ threadId: thread.id, text: "Eleven", limit: 10 });

    expect(eleventh).toEqual({ state: "limit-reached", count: 10 });
    const queue = await store.read(thread.id);
    expect(queue?.items).toHaveLength(10);
  });

  it("reports a missing thread instead of writing a queue item", async () => {
    await expect(store.add({ threadId: "gone", text: "Hello", limit: 10 })).resolves.toEqual({
      state: "missing",
    });
    await expect(store.read("gone")).resolves.toBeNull();
  });

  it("edits only the named prompt and keeps its place", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });

    const edited = await store.edit({ threadId: thread.id, itemId: "q-1", text: "First, fixed" });

    expect(edited).toMatchObject({ id: "q-1", text: "First, fixed" });
    const queue = await store.read(thread.id);
    expect(queue?.items.map((item) => item.text)).toEqual(["First, fixed", "Second"]);
    await expect(
      store.edit({ threadId: "another-thread", itemId: "q-1", text: "No" }),
    ).resolves.toBeNull();
  });

  it("removes the named prompt and reports whether it was there", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });

    await expect(store.remove({ threadId: thread.id, itemId: "q-1" })).resolves.toBe(true);
    await expect(store.remove({ threadId: thread.id, itemId: "q-1" })).resolves.toBe(false);
    const queue = await store.read(thread.id);
    expect(queue?.items.map((item) => item.id)).toEqual(["q-2"]);
  });

  it("reorders the queue and refuses a list that does not name every prompt once", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });
    await store.add({ id: "q-3", threadId: thread.id, text: "Third", limit: 10 });

    const reordered = await store.reorder({ threadId: thread.id, ids: ["q-3", "q-1", "q-2"] });
    expect(reordered?.map((item) => item.id)).toEqual(["q-3", "q-1", "q-2"]);

    await expect(store.reorder({ threadId: thread.id, ids: ["q-3", "q-1"] })).resolves.toBeNull();
    await expect(
      store.reorder({ threadId: thread.id, ids: ["q-3", "q-1", "q-1"] }),
    ).resolves.toBeNull();
    const queue = await store.read(thread.id);
    expect(queue?.items.map((item) => item.id)).toEqual(["q-3", "q-1", "q-2"]);
  });

  it("moves the chosen prompt to the front for Send now", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });

    const moved = await store.sendNow({ threadId: thread.id, itemId: "q-2" });

    expect(moved).toMatchObject({ id: "q-2", text: "Second" });
    const queue = await store.read(thread.id);
    expect(queue?.items.map((item) => item.id)).toEqual(["q-2", "q-1"]);
    await expect(store.sendNow({ threadId: thread.id, itemId: "missing" })).resolves.toBeNull();
  });

  it("holds the paused flag on the thread", async () => {
    const thread = await openThread();

    await expect(store.setPaused({ threadId: thread.id, paused: true })).resolves.toBe(true);
    await expect(store.read(thread.id)).resolves.toMatchObject({ paused: true });
    await expect(store.setPaused({ threadId: thread.id, paused: false })).resolves.toBe(true);
    await expect(store.read(thread.id)).resolves.toMatchObject({ paused: false });
    await expect(store.setPaused({ threadId: "gone", paused: true })).resolves.toBe(false);
  });

  it("clears the paused flag when the last prompt leaves the queue", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });
    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });
    await store.setPaused({ threadId: thread.id, paused: true });

    await store.remove({ threadId: thread.id, itemId: "q-1" });
    await expect(store.read(thread.id)).resolves.toMatchObject({ paused: true });

    await store.remove({ threadId: thread.id, itemId: "q-2" });
    await expect(store.read(thread.id)).resolves.toMatchObject({ paused: false, items: [] });
  });

  it("drops the queue when the chat is archived", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });

    await threads.setArchived({ id: thread.id, archived: true, deletedAt: new Date() });

    const rows = await database.select().from(chatQueueItem);
    expect(rows).toEqual([]);
  });

  it("drops the queue when the chat is deleted, but not when it is restored", async () => {
    const thread = await openThread();
    await store.add({ id: "q-1", threadId: thread.id, text: "First", limit: 10 });

    await threads.setArchived({ id: thread.id, archived: true, deletedAt: new Date() });
    await threads.setArchived({ id: thread.id, archived: false, deletedAt: null });
    expect(await store.read(thread.id)).toMatchObject({ items: [] });

    await store.add({ id: "q-2", threadId: thread.id, text: "Second", limit: 10 });
    await threads.remove(thread.id);
    const rows = await database.select().from(chatQueueItem);
    expect(rows).toEqual([]);
  });
});
