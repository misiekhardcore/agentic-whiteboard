import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { organization, user, workspace } from "./schema";
import { threadStores } from "./thread-store";
import type { ThreadDatabase, ThreadStore } from "./thread-store";

const clients: PGlite[] = [];
let client: PGlite;
let store: ThreadStore;

beforeEach(async () => {
  client = new PGlite();
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-grace", name: "Grace", email: "grace@example.com" },
  ]);
  await database.insert(organization).values([
    { id: "org-1", name: "Analytical", slug: "analytical" },
    { id: "org-2", name: "Other", slug: "other" },
  ]);
  await database.insert(workspace).values([
    { id: "ws-1", accountId: "org-1", name: "Launch plan", docRoomId: "room-1" },
    { id: "ws-secret", accountId: "org-2", name: "Secret", docRoomId: "room-2" },
  ]);

  store = threadStores(database as unknown as ThreadDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((open) => open.close()));
});

async function openThread(
  input: Partial<{ workspaceId: string | null; title: string; userId: string }> = {},
) {
  return store.create({
    userId: input.userId ?? "user-ada",
    accountId: "org-1",
    workspaceId: input.workspaceId === undefined ? "ws-1" : input.workspaceId,
    title: input.title,
  });
}

describe("the chat thread store", () => {
  it("creates a thread with a default title and the workspace it was started about", async () => {
    const thread = await openThread();

    expect(thread).toMatchObject({
      title: "New chat",
      userId: "user-ada",
      accountId: "org-1",
      workspaceId: "ws-1",
      workspaceName: "Launch plan",
      archivedAt: null,
      deletedAt: null,
    });
    await expect(store.findById(thread.id)).resolves.toMatchObject({ id: thread.id });
  });

  it("never joins a workspace name from another account", async () => {
    const thread = await openThread({ workspaceId: "ws-secret" });

    expect(thread.workspaceName).toBeNull();
  });

  it("lists the person's threads newest first and hides archived ones by default", async () => {
    const first = await openThread({ title: "First" });
    const second = await openThread({ title: "Second", workspaceId: null });
    await store.touch(first.id, new Date("2026-12-09T09:00:00.000Z"));
    await store.touch(second.id, new Date("2026-12-09T10:00:00.000Z"));
    await store.setArchived({
      id: first.id,
      archived: true,
      deletedAt: new Date("2027-01-08T10:00:00.000Z"),
    });

    const active = await store.listForUser({
      userId: "user-ada",
      includeArchived: false,
      limit: 20,
    });

    expect(active.threads.map((thread) => thread.title)).toEqual(["Second"]);
    expect(active.threads[0]).toMatchObject({ context: null });
    expect(active.total).toBe(1);

    const all = await store.listForUser({ userId: "user-ada", includeArchived: true, limit: 20 });
    expect(all.threads.map((thread) => thread.id)).toEqual([second.id, first.id]);
    expect(all.threads[1]).toMatchObject({
      context: { workspaceId: "ws-1", workspaceName: "Launch plan" },
    });
  });

  it("continues a list from the thread the cursor names", async () => {
    const first = await openThread({ title: "One" });
    const second = await openThread({ title: "Two" });
    const third = await openThread({ title: "Three" });
    await store.touch(first.id, new Date("2026-12-09T09:00:00.000Z"));
    await store.touch(second.id, new Date("2026-12-09T10:00:00.000Z"));
    await store.touch(third.id, new Date("2026-12-09T11:00:00.000Z"));

    const page = await store.listForUser({ userId: "user-ada", includeArchived: true, limit: 2 });
    expect(page.threads.map((thread) => thread.id)).toEqual([third.id, second.id]);
    expect(page.total).toBe(3);
    expect(page.nextCursor).not.toBeNull();

    const rest = await store.listForUser({
      userId: "user-ada",
      includeArchived: true,
      limit: 2,
      cursor: page.nextCursor ?? "",
    });
    expect(rest.threads.map((thread) => thread.id)).toEqual([first.id]);
    expect(rest.nextCursor).toBeNull();
  });

  it("names a thread from its first message only while the title is the default", async () => {
    const thread = await openThread();

    await store.nameFromFirstMessage(thread.id, "Plan the invoicing schema");
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      title: "Plan the invoicing schema",
    });

    await store.nameFromFirstMessage(thread.id, "A later message");
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      title: "Plan the invoicing schema",
    });
  });

  it("names a thread once with a model title, then refuses a second name", async () => {
    const thread = await openThread();

    await expect(store.nameGeneratedThread(thread.id, { title: "Invoicing schema" })).resolves.toBe(
      true,
    );
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      title: "Invoicing schema",
      titleGenerated: true,
    });

    await expect(store.nameGeneratedThread(thread.id, { title: "A later turn" })).resolves.toBe(
      false,
    );
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      title: "Invoicing schema",
    });
  });

  it("lets the model replace an earlier rename, and keeps a rename made after it", async () => {
    const thread = await openThread();

    await store.rename(thread.id, "Q1 launch");
    await expect(store.findById(thread.id)).resolves.toMatchObject({ titleGenerated: false });

    await expect(store.nameGeneratedThread(thread.id, { title: "Invoicing schema" })).resolves.toBe(
      true,
    );
    await expect(store.findById(thread.id)).resolves.toMatchObject({ title: "Invoicing schema" });

    await store.rename(thread.id, "Q1 launch");
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      title: "Q1 launch",
      titleGenerated: true,
    });
  });

  it("renames without touching the context or the archive state", async () => {
    const thread = await openThread();

    const renamed = await store.rename(thread.id, "Q1 launch");

    expect(renamed).toMatchObject({
      title: "Q1 launch",
      workspaceId: "ws-1",
      archivedAt: null,
    });
  });

  it("lists only the threads whose thirty days have run out", async () => {
    const thread = await openThread();
    const now = new Date("2026-12-09T10:00:00.000Z");

    await store.setArchived({
      id: thread.id,
      archived: true,
      deletedAt: new Date("2027-01-08T10:00:00.000Z"),
    });
    await expect(store.expired(now)).resolves.toEqual([]);

    await store.setArchived({
      id: thread.id,
      archived: true,
      deletedAt: new Date("2026-12-08T10:00:00.000Z"),
    });
    const due = await store.expired(now);
    expect(due.map((one) => one.id)).toEqual([thread.id]);

    await store.setArchived({ id: thread.id, archived: false, deletedAt: null });
    await expect(store.expired(now)).resolves.toEqual([]);
  });

  it("removes the row when the transcript is already gone", async () => {
    const thread = await openThread();

    await store.remove(thread.id);

    await expect(store.findById(thread.id)).resolves.toBeNull();
  });

  it("keeps a deleted person's threads from surviving the person", async () => {
    await openThread();
    await client.exec("DELETE FROM \"user\" WHERE id = 'user-ada'");

    const rows = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "chat_thread"',
    );
    expect(rows.rows[0]?.count).toBe(0);
  });
});
