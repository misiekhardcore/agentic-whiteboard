import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, describe, expect, it } from "vitest";

import { docRoom, user, workspace, workspaceActivity } from "./schema";
import { workspaceStores } from "./workspace-store";
import type { WorkspaceDatabase } from "./workspace-store";

const clients: PGlite[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function stores() {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values({
    id: "user-ada",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
  });

  return { store: workspaceStores(database as unknown as WorkspaceDatabase), database };
}

function row(overrides: Partial<typeof workspace.$inferInsert> = {}) {
  return {
    id: "ws-1",
    accountId: "account-1",
    name: "Activation",
    description: null,
    status: "PLANNING",
    docRoomId: "doc-1",
    ...overrides,
  };
}

const create = (overrides: { name?: string; limit?: number | null } = {}) => ({
  accountId: "account-1",
  name: overrides.name ?? "New workspace",
  createdBy: "user-ada",
  limit: overrides.limit === undefined ? 3 : overrides.limit,
});

describe("the workspace store's plan limit", () => {
  it("counts the account's live rows and leaves archived and foreign ones out", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values([
      row({ id: "ws-1", docRoomId: "doc-1" }),
      row({ id: "ws-2", docRoomId: "doc-2" }),
      row({
        id: "ws-archived",
        docRoomId: "doc-3",
        archivedAt: new Date("2026-11-01T09:00:00Z"),
      }),
      row({ id: "ws-other", docRoomId: "doc-4", accountId: "account-2" }),
    ]);

    expect(await store.countActive("account-1")).toBe(2);
    expect(await store.countActive("account-3")).toBe(0);
  });

  it("creates under the limit and refuses the row above it with the count", async () => {
    const { store } = await stores();

    expect(await store.createWithinLimit(create({ name: "One", limit: 1 }))).toMatchObject({
      state: "created",
    });

    const refused = await store.createWithinLimit(create({ name: "Two", limit: 1 }));

    expect(refused).toEqual({ state: "limit-reached", count: 1 });
    expect(await store.countActive("account-1")).toBe(1);
  });

  it("writes no workspace and no creation row for a refused create", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values(row());

    await store.createWithinLimit(create({ limit: 1 }));

    const created = await database
      .select()
      .from(workspaceActivity)
      .where(eq(workspaceActivity.kind, "CREATED"));

    expect(created).toHaveLength(0);
  });

  it("creates twenty on a plan with no limit", async () => {
    const { store } = await stores();

    for (let index = 0; index < 20; index += 1) {
      const outcome = await store.createWithinLimit(create({ name: `W${index}`, limit: null }));
      expect(outcome.state).toBe("created");
    }

    expect(await store.countActive("account-1")).toBe(20);
  });

  it("opens the document room of a workspace it creates", async () => {
    const { store, database } = await stores();
    const outcome = await store.createWithinLimit(create({ limit: 3 }));
    if (outcome.state !== "created") throw new Error("expected the workspace to be created");

    const created = await database
      .select()
      .from(workspace)
      .where(eq(workspace.id, outcome.workspace.id));
    const rooms = await database
      .select()
      .from(docRoom)
      .where(eq(docRoom.roomId, created[0]?.docRoomId ?? ""));

    expect(rooms).toHaveLength(1);
  });

  it("gives only one of two simultaneous creates the last free slot", async () => {
    const { store } = await stores();

    const outcomes = await Promise.all([
      store.createWithinLimit(create({ name: "First", limit: 1 })),
      store.createWithinLimit(create({ name: "Second", limit: 1 })),
    ]);

    expect(outcomes.filter((outcome) => outcome.state === "created")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.state === "limit-reached")).toHaveLength(1);
    expect(await store.countActive("account-1")).toBe(1);
  });
});

describe("the workspace store's restore", () => {
  it("takes a slot back and refuses a restore that would go over the limit", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values([
      row({ id: "ws-1", docRoomId: "doc-1" }),
      row({ id: "ws-2", docRoomId: "doc-2" }),
      row({
        id: "ws-3",
        docRoomId: "doc-3",
        archivedAt: new Date("2026-11-01T09:00:00Z"),
      }),
    ]);

    const refused = await store.restoreWithinLimit({
      id: "ws-3",
      accountId: "account-1",
      actorUserId: "user-ada",
      limit: 2,
    });

    expect(refused).toEqual({ state: "limit-reached", count: 2 });

    await store.setArchived({ id: "ws-1", archived: true, actorUserId: "user-ada" });

    const restored = await store.restoreWithinLimit({
      id: "ws-3",
      accountId: "account-1",
      actorUserId: "user-ada",
      limit: 2,
    });

    expect(restored).toEqual({ state: "restored" });
  });

  it("restores into a freed slot and restores without counting on a paid plan", async () => {
    const { store, database } = await stores();
    await database
      .insert(workspace)
      .values([
        row({ id: "ws-1", docRoomId: "doc-1" }),
        row({ id: "ws-2", docRoomId: "doc-2", archivedAt: new Date("2026-11-01T09:00:00Z") }),
      ]);

    const freed = await store.restoreWithinLimit({
      id: "ws-2",
      accountId: "account-1",
      actorUserId: "user-ada",
      limit: null,
    });

    expect(freed).toEqual({ state: "restored" });
    expect(await store.countActive("account-1")).toBe(2);

    await database.insert(workspace).values(row({ id: "ws-3", docRoomId: "doc-3" }));

    const paid = await store.restoreWithinLimit({
      id: "ws-3",
      accountId: "account-1",
      actorUserId: "user-ada",
      limit: null,
    });

    expect(paid).toEqual({ state: "restored" });
  });
});

describe("the workspace store's delete", () => {
  it("removes the row with its document and keeps the activity rows it wrote", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values(row());
    await database.insert(docRoom).values({ roomId: "doc-1" });

    await store.remove({ id: "ws-1", accountId: "account-1", actorUserId: "user-ada" });

    expect(await database.select().from(workspace)).toHaveLength(0);
    expect(await database.select().from(docRoom)).toHaveLength(0);
    expect(await store.countActive("account-1")).toBe(0);

    const activity = await database
      .select()
      .from(workspaceActivity)
      .where(eq(workspaceActivity.kind, "DELETED"));

    expect(activity[0]?.workspaceId).toBe("ws-1");
  });

  it("frees the slot for the very next create", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values(row());

    await store.remove({ id: "ws-1", accountId: "account-1", actorUserId: "user-ada" });

    expect(await store.createWithinLimit(create({ name: "Again", limit: 1 }))).toMatchObject({
      state: "created",
    });
  });

  it("removes an archived workspace as readily as a live one", async () => {
    const { store, database } = await stores();
    await database
      .insert(workspace)
      .values([
        row({ id: "ws-2", docRoomId: "doc-2", archivedAt: new Date("2026-11-01T09:00:00Z") }),
      ]);

    await store.remove({ id: "ws-2", accountId: "account-1", actorUserId: "user-ada" });

    expect(await database.select().from(workspace)).toHaveLength(0);
  });
});
