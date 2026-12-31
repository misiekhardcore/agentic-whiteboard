import { describe, expect, it } from "vitest";

import { user, workspace, workspaceShareLink } from "./schema";
import { shareStores } from "./share-store";
import { testDatabase } from "./test-support/database";

async function stores() {
  const database = await testDatabase();
  return { store: shareStores(database), database };
}

const ada = { id: "user-ada", name: "Ada", email: "ada@example.com" };

function workspaceRow(overrides: Partial<typeof workspace.$inferInsert> = {}) {
  return {
    id: "ws-1",
    organizationId: "org-1",
    name: "Activation",
    docRoomId: "doc-1",
    ...overrides,
  };
}

describe("the share store", () => {
  it("stores one link per workspace and reads who created it", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(workspaceRow());

    const created = await store.create({
      workspaceId: "ws-1",
      token: "token-1",
      createdByUserId: ada.id,
    });

    expect(created).toMatchObject({
      workspaceId: "ws-1",
      token: "token-1",
      createdByUserId: ada.id,
      createdBy: "Ada",
    });
    expect(await store.find("ws-1")).toEqual(created);
  });

  it("keeps the first link when a second create names the same workspace", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(workspaceRow());

    await store.create({ workspaceId: "ws-1", token: "token-1", createdByUserId: ada.id });
    const second = await store.create({
      workspaceId: "ws-1",
      token: "token-2",
      createdByUserId: ada.id,
    });

    expect(second.token).toBe("token-1");
    const rows = await database.select().from(workspaceShareLink);
    expect(rows).toHaveLength(1);
  });

  it("resolves a token to its live workspace and stops after revoke", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(workspaceRow());

    await store.create({ workspaceId: "ws-1", token: "token-1", createdByUserId: ada.id });

    expect(await store.resolve("token-1")).toMatchObject({
      id: "ws-1",
      archived: false,
      permission: "view",
    });
    expect(await store.resolve("token-other")).toBeNull();

    expect(await store.revoke("ws-1")).toBe(true);
    expect(await store.resolve("token-1")).toBeNull();
    expect(await store.revoke("ws-1")).toBe(false);
  });

  it("deletes the link when its workspace is archived and does not restore it", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(workspaceRow());

    await store.create({ workspaceId: "ws-1", token: "token-1", createdByUserId: ada.id });
    const { workspaceStores } = await import("./workspace-store");
    const workspaces = workspaceStores(database);

    await workspaces.setArchived({ id: "ws-1", archived: true, actorUserId: ada.id });
    expect(await store.find("ws-1")).toBeNull();

    await workspaces.setArchived({ id: "ws-1", archived: false, actorUserId: ada.id });
    expect(await store.find("ws-1")).toBeNull();
  });

  it("removes the link with its workspace", async () => {
    const { store, database } = await stores();
    await database.insert(user).values(ada);
    await database.insert(workspace).values(workspaceRow());

    await store.create({ workspaceId: "ws-1", token: "token-1", createdByUserId: ada.id });
    const { workspaceStores } = await import("./workspace-store");
    await workspaceStores(database).remove({
      id: "ws-1",
      organizationId: "org-1",
      actorUserId: ada.id,
    });

    expect(await store.find("ws-1")).toBeNull();
    expect(await store.resolve("token-1")).toBeNull();
  });
});
