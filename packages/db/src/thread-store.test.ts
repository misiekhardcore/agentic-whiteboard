import { beforeEach, describe, expect, it } from "vitest";

import { member, organization, user, workspace } from "./schema";
import { migrateTestDatabase, testClient } from "./test-support/database";
import { threadStores } from "./thread-store";
import type { ThreadDatabase, ThreadStore } from "./thread-store";

let client: ReturnType<typeof testClient>;
let store: ThreadStore;

beforeEach(async () => {
  client = testClient();
  const database = await migrateTestDatabase(client);

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-grace", name: "Grace", email: "grace@example.com" },
  ]);
  await database.insert(organization).values([
    { id: "org-1", name: "Analytical", slug: "analytical" },
    { id: "org-2", name: "Other", slug: "other" },
  ]);
  await database.insert(member).values([
    { id: "member-ada-org1", organizationId: "org-1", userId: "user-ada", role: "owner" },
    { id: "member-grace-org1", organizationId: "org-1", userId: "user-grace", role: "member" },
    { id: "member-ada-org2", organizationId: "org-2", userId: "user-ada", role: "owner" },
  ]);
  await database.insert(workspace).values([
    { id: "ws-1", organizationId: "org-1", name: "Launch plan", docRoomId: "room-1" },
    { id: "ws-secret", organizationId: "org-2", name: "Secret", docRoomId: "room-2" },
  ]);

  store = threadStores(database as unknown as ThreadDatabase);
});

async function openThread(
  input: Partial<{
    workspaceId: string | null;
    title: string;
    memberId: string;
  }> = {},
) {
  return store.create({
    memberId: input.memberId ?? "member-ada-org1",
    workspaceId: input.workspaceId === undefined ? "ws-1" : input.workspaceId,
    title: input.title,
  });
}

describe("the chat thread store", () => {
  it("creates a thread with a default title and the workspace it was started about", async () => {
    const thread = await openThread();

    expect(thread).toMatchObject({
      title: "New chat",
      memberId: "member-ada-org1",
      workspaceId: "ws-1",
      workspaceName: "Launch plan",
      archivedAt: null,
      deletedAt: null,
    });
    await expect(store.findById(thread.id)).resolves.toMatchObject({ id: thread.id });
  });

  it("never joins a workspace name from another organization", async () => {
    const thread = await openThread({ workspaceId: "ws-secret" });

    expect(thread.workspaceName).toBeNull();
  });

  it("lists the member's threads newest first and hides archived ones by default", async () => {
    const first = await openThread({ title: "First" });
    const second = await openThread({ title: "Second", workspaceId: null });
    await store.touch(first.id, new Date("2026-12-09T09:00:00.000Z"));
    await store.touch(second.id, new Date("2026-12-09T10:00:00.000Z"));
    await store.setArchived({
      id: first.id,
      archived: true,
      deletedAt: new Date("2027-01-08T10:00:00.000Z"),
    });

    const active = await store.listForMember({
      memberId: "member-ada-org1",
      includeArchived: false,
      limit: 20,
    });

    expect(active.threads.map((thread) => thread.title)).toEqual(["Second"]);
    expect(active.threads[0]).toMatchObject({ context: null });
    expect(active.total).toBe(1);

    const all = await store.listForMember({
      memberId: "member-ada-org1",
      includeArchived: true,
      limit: 20,
    });
    expect(all.threads.map((thread) => thread.id)).toEqual([second.id, first.id]);
    expect(all.threads[1]).toMatchObject({
      context: { workspaceId: "ws-1", workspaceName: "Launch plan" },
    });
  });

  it("lists only the threads in the membership it is asked for", async () => {
    const elsewhere = await openThread({
      title: "Other organization",
      memberId: "member-ada-org2",
      workspaceId: null,
    });
    const teammate = await openThread({
      title: "Teammate",
      memberId: "member-grace-org1",
      workspaceId: null,
    });
    const here = await openThread({ title: "This organization", workspaceId: null });

    const list = await store.listForMember({
      memberId: "member-ada-org2",
      includeArchived: true,
      limit: 20,
    });

    expect(list.threads.map((thread) => thread.id)).toEqual([elsewhere.id]);
    expect(list.total).toBe(1);
    expect(list.threads.map((thread) => thread.id)).not.toContain(here.id);
    expect(list.threads.map((thread) => thread.id)).not.toContain(teammate.id);
  });

  it("continues a list from the thread the cursor names", async () => {
    const first = await openThread({ title: "One" });
    const second = await openThread({ title: "Two" });
    const third = await openThread({ title: "Three" });
    await store.touch(first.id, new Date("2026-12-09T09:00:00.000Z"));
    await store.touch(second.id, new Date("2026-12-09T10:00:00.000Z"));
    await store.touch(third.id, new Date("2026-12-09T11:00:00.000Z"));

    const page = await store.listForMember({
      memberId: "member-ada-org1",
      includeArchived: true,
      limit: 2,
    });
    expect(page.threads.map((thread) => thread.id)).toEqual([third.id, second.id]);
    expect(page.total).toBe(3);
    expect(page.nextCursor).not.toBeNull();

    const rest = await store.listForMember({
      memberId: "member-ada-org1",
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

  it("writes a model title over an earlier rename, and keeps a later rename", async () => {
    const thread = await openThread();

    await store.rename(thread.id, "Q1 launch");
    await store.rename(thread.id, "Invoicing schema");
    await expect(store.findById(thread.id)).resolves.toMatchObject({ title: "Invoicing schema" });

    await store.rename(thread.id, "Q1 launch");
    await expect(store.findById(thread.id)).resolves.toMatchObject({ title: "Q1 launch" });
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

  it("keeps a revoked member's threads and shows them again on re-invite", async () => {
    const thread = await openThread();

    await client.exec("UPDATE member SET revoked_at = now() WHERE id = 'member-ada-org1'");
    await expect(store.findById(thread.id)).resolves.toMatchObject({
      id: thread.id,
      memberId: "member-ada-org1",
    });

    await client.exec("UPDATE member SET revoked_at = NULL WHERE id = 'member-ada-org1'");
    const list = await store.listForMember({
      memberId: "member-ada-org1",
      includeArchived: true,
      limit: 20,
    });
    expect(list.threads.map((one) => one.id)).toEqual([thread.id]);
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
