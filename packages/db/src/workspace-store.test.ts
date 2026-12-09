import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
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
  const client = new PGlite();
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  return { store: workspaceStores(database as unknown as WorkspaceDatabase), database };
}

const ada = {
  id: "user-ada",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: true,
};

const grace = {
  id: "user-grace",
  name: "Grace",
  email: "grace@example.com",
  emailVerified: true,
};

function row(overrides: Partial<typeof workspace.$inferInsert> = {}) {
  return {
    id: "ws-1",
    accountId: "account-1",
    name: "Activation",
    description: "The onboarding flow.",
    status: "PLANNING",
    docRoomId: "doc-1",
    updatedAt: new Date("2026-11-20T09:00:00.000Z"),
    ...overrides,
  };
}

describe("the workspace store's index read", () => {
  it("reads only the account's workspaces, archived ones on request", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values([
      row(),
      row({
        id: "ws-archived",
        name: "Old notes",
        archivedAt: new Date("2026-11-01T09:00:00.000Z"),
      }),
      row({ id: "ws-other", accountId: "account-2", name: "Somebody else" }),
    ]);

    const active = await store.list("account-1", { archived: "exclude" });
    const all = await store.list("account-1", { archived: "include" });
    const archivedOnly = await store.list("account-1", { archived: "only" });

    expect(active.map((item) => item.id)).toEqual(["ws-1"]);
    expect(active[0]?.archivedAt).toBeNull();
    expect(all.map((item) => item.id).sort()).toEqual(["ws-1", "ws-archived"]);
    expect(archivedOnly.map((item) => item.id)).toEqual(["ws-archived"]);
    expect(all.find((item) => item.id === "ws-archived")?.archivedAt).toEqual(
      new Date("2026-11-01T09:00:00.000Z"),
    );
  });

  it("states the newest activity and the person it names", async () => {
    const { store, database } = await stores();
    await database.insert(user).values([ada, grace]);
    await database.insert(workspace).values(row());
    await database.insert(workspaceActivity).values([
      {
        id: "wa-1",
        workspaceId: "ws-1",
        actorUserId: ada.id,
        kind: "created",
        createdAt: new Date("2026-11-10T09:00:00.000Z"),
      },
      {
        id: "wa-2",
        workspaceId: "ws-1",
        actorUserId: grace.id,
        kind: "renamed",
        createdAt: new Date("2026-11-24T09:00:00.000Z"),
      },
    ]);

    const [workspaceRow] = await store.list("account-1", { archived: "exclude" });

    expect(workspaceRow).toMatchObject({
      lastActivityAt: new Date("2026-11-24T09:00:00.000Z"),
      touchedBy: "Grace",
      status: "PLANNING",
      description: "The onboarding flow.",
      surfaces: ["doc", "canvas"],
    });
  });

  it("falls back to the row's update time when no activity is recorded", async () => {
    const { store, database } = await stores();
    await database
      .insert(workspace)
      .values(row({ updatedAt: new Date("2026-11-22T09:00:00.000Z") }));

    const [workspaceRow] = await store.list("account-1", { archived: "exclude" });

    expect(workspaceRow).toMatchObject({
      lastActivityAt: new Date("2026-11-22T09:00:00.000Z"),
      touchedBy: null,
    });
  });
});

describe("the workspace store's archive stamp", () => {
  it("sets the stamp and records who archived, then clears both on restore", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());

    await store.setArchived({ id: "ws-1", archived: true, actorUserId: ada.id });

    const archived = await store.findById("ws-1");
    expect(archived?.archivedAt).not.toBeNull();

    const kinds = async () =>
      (
        await database
          .select({ kind: workspaceActivity.kind, actorUserId: workspaceActivity.actorUserId })
          .from(workspaceActivity)
          .where(eq(workspaceActivity.workspaceId, "ws-1"))
      ).map((activity) => activity.kind);
    expect(await kinds()).toEqual(["archived"]);

    await store.setArchived({ id: "ws-1", archived: false, actorUserId: ada.id });

    const restored = await store.findById("ws-1");
    expect(restored?.archivedAt).toBeNull();
    expect(await kinds()).toEqual(["archived", "restored"]);
  });
});

describe("the workspace store's create", () => {
  it("writes the blank row and its creation activity together", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);

    const created = await store.create({
      accountId: "account-1",
      name: "Untitled workspace",
      createdBy: ada.id,
    });

    expect(created).toMatchObject({ name: "Untitled workspace", status: "PLANNING" });

    const [workspaceRow] = await store.list("account-1", { archived: "exclude" });
    expect(workspaceRow).toMatchObject({
      id: created.id,
      name: "Untitled workspace",
      touchedBy: "Ada",
    });

    const [createdRow] = await database
      .select({ docRoomId: workspace.docRoomId })
      .from(workspace)
      .where(eq(workspace.id, created.id));
    const rooms = await database
      .select()
      .from(docRoom)
      .where(eq(docRoom.roomId, createdRow?.docRoomId ?? "missing"));
    expect(rooms).toHaveLength(1);
  });
});

describe("the workspace store's update", () => {
  async function kindsOf(database: Awaited<ReturnType<typeof stores>>["database"]) {
    const rows = await database
      .select({ kind: workspaceActivity.kind, actorUserId: workspaceActivity.actorUserId })
      .from(workspaceActivity)
      .where(eq(workspaceActivity.workspaceId, "ws-1"));

    return rows;
  }

  it("writes the renamed row and its activity together", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());

    const updated = await store.update({ id: "ws-1", name: "Activation v2", actorUserId: ada.id });

    expect(updated).toEqual({
      id: "ws-1",
      name: "Activation v2",
      description: "The onboarding flow.",
      status: "PLANNING",
    });

    const [stored] = await database.select().from(workspace).where(eq(workspace.id, "ws-1"));
    expect(stored?.name).toBe("Activation v2");
    expect(stored?.updatedAt.getTime()).toBeGreaterThan(
      new Date("2026-11-20T09:00:00.000Z").getTime(),
    );

    expect(await kindsOf(database)).toEqual([{ kind: "renamed", actorUserId: ada.id }]);
  });

  it("records a stage move and a description change as their own rows", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());

    await store.update({
      id: "ws-1",
      status: "IN_REVIEW",
      description: "Ready for review.",
      actorUserId: ada.id,
    });

    const [stored] = await database.select().from(workspace).where(eq(workspace.id, "ws-1"));
    expect(stored).toMatchObject({ status: "IN_REVIEW", description: "Ready for review." });

    const activities = await kindsOf(database);
    expect(activities.map((activity) => activity.kind).sort()).toEqual([
      "described",
      "stage-moved",
    ]);
    expect(new Set(activities.map((activity) => activity.actorUserId))).toEqual(new Set([ada.id]));
  });

  it("writes nothing and records nothing when the named fields already hold those values", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());
    const before = await store.findById("ws-1");

    const updated = await store.update({
      id: "ws-1",
      name: "Activation",
      description: "The onboarding flow.",
      status: "PLANNING",
      actorUserId: ada.id,
    });

    expect(updated).toEqual({
      id: "ws-1",
      name: "Activation",
      description: "The onboarding flow.",
      status: "PLANNING",
    });

    const after = await store.findById("ws-1");
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
    expect(await kindsOf(database)).toEqual([]);
  });

  it("clears the description when the caller sends null", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());

    const updated = await store.update({ id: "ws-1", description: null, actorUserId: ada.id });

    expect(updated.description).toBeNull();
    expect((await kindsOf(database)).map((activity) => activity.kind)).toEqual(["described"]);
  });
});
