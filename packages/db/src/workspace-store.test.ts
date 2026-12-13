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

    const active = await store.list("account-1", { includeArchived: false });
    const all = await store.list("account-1", { includeArchived: true });

    expect(active.map((item) => item.id)).toEqual(["ws-1"]);
    expect(active[0]?.archivedAt).toBeNull();
    expect(all.map((item) => item.id).sort()).toEqual(["ws-1", "ws-archived"]);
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
        accountId: "account-1",
        actorUserId: ada.id,
        kind: "CREATED",
        createdAt: new Date("2026-11-10T09:00:00.000Z"),
      },
      {
        id: "wa-2",
        workspaceId: "ws-1",
        accountId: "account-1",
        actorUserId: grace.id,
        kind: "RENAMED",
        createdAt: new Date("2026-11-24T09:00:00.000Z"),
      },
    ]);

    const [workspaceRow] = await store.list("account-1", { includeArchived: false });

    expect(workspaceRow).toMatchObject({
      lastActivityAt: new Date("2026-11-24T09:00:00.000Z"),
      touchedBy: "Grace",
      status: "PLANNING",
      description: "The onboarding flow.",
      surfaces: ["doc", "canvas"],
    });
  });

  it("states both surfaces for every workspace, before its canvas holds anything", async () => {
    const { store, database } = await stores();
    await database.insert(workspace).values(row());

    const [workspaceRow] = await store.list("account-1", { includeArchived: false });

    expect(workspaceRow?.surfaces).toEqual(["doc", "canvas"]);
  });

  it("falls back to the row's update time when no activity is recorded", async () => {
    const { store, database } = await stores();
    await database
      .insert(workspace)
      .values(row({ updatedAt: new Date("2026-11-22T09:00:00.000Z") }));

    const [workspaceRow] = await store.list("account-1", { includeArchived: false });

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
    expect(await kinds()).toEqual(["ARCHIVED"]);

    await store.setArchived({ id: "ws-1", archived: false, actorUserId: ada.id });

    const restored = await store.findById("ws-1");
    expect(restored?.archivedAt).toBeNull();
    expect(await kinds()).toEqual(["ARCHIVED", "RESTORED"]);
  });
});

describe("the workspace store's create", () => {
  it("writes the blank row and its creation activity together", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);

    const outcome = await store.createWithinLimit({
      accountId: "account-1",
      name: "Untitled workspace",
      createdBy: ada.id,
      limit: 3,
    });
    if (outcome.state !== "created") throw new Error("expected the workspace to be created");
    const created = outcome.workspace;

    expect(created).toMatchObject({ name: "Untitled workspace", status: "PLANNING" });

    const [workspaceRow] = await store.list("account-1", { includeArchived: false });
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

  it("writes the description the person gave at creation", async () => {
    const { store } = await stores();

    const outcome = await store.createWithinLimit({
      accountId: "account-1",
      name: "Activation",
      description: "The onboarding flow.",
      createdBy: null,
      limit: null,
    });
    if (outcome.state !== "created") throw new Error("expected the workspace to be created");
    const created = outcome.workspace;

    const [workspaceRow] = await store.list("account-1", { includeArchived: false });
    expect(workspaceRow).toMatchObject({
      id: created.id,
      name: "Activation",
      description: "The onboarding flow.",
    });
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

    expect(await kindsOf(database)).toEqual([{ kind: "RENAMED", actorUserId: ada.id }]);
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
      "DESCRIBED",
      "STAGE_MOVED",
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

  it("records the prior value, the account and the asking person on the row", async () => {
    const { store, database } = await stores();
    await database.insert(user).values([ada, grace]);
    await database.insert(workspace).values(row());

    await store.update({
      id: "ws-1",
      name: "Activation v2",
      actorUserId: ada.id,
      audit: {
        actorType: "AGENT",
        actorUserId: null,
        requestedByUserId: ada.id,
        approvedByUserId: grace.id,
        runId: "run-1",
        proposalId: "proposal-1",
        startedAt: Date.now(),
        input: { name: "Activation v2" },
      },
    });

    const rows = await database.select().from(workspaceActivity);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      surface: "WORKSPACE",
      kind: "RENAMED",
      accountId: "account-1",
      actorType: "AGENT",
      actorUserId: null,
      requestedByUserId: ada.id,
      approvedByUserId: grace.id,
      runId: "run-1",
      proposalId: "proposal-1",
      details: { from: "Activation", to: "Activation v2" },
    });
    expect(rows[0]?.inputHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("writes nothing when the stage already holds the asked value", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database
      .insert(workspace)
      .values(row({ archivedAt: new Date("2026-11-01T09:00:00.000Z") }));

    await store.setArchived({ id: "ws-1", archived: true, actorUserId: ada.id });

    expect(await kindsOf(database)).toEqual([]);
  });

  it("clears the description when the caller sends null", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(row());

    const updated = await store.update({ id: "ws-1", description: null, actorUserId: ada.id });

    expect(updated.description).toBeNull();
    expect((await kindsOf(database)).map((activity) => activity.kind)).toEqual(["DESCRIBED"]);
  });
});
