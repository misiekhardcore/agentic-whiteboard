import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { beforeEach, describe, expect, it } from "vitest";

import { activityStores } from "./activity-store";
import type { ActivityStores } from "./activity-store";
import { user, workspace, workspaceActivity } from "./schema";
import { testDatabase } from "./test-support/database";

let database: NodePgDatabase;
let store: ActivityStores;

type ActivitySeed = {
  id: string;
  organizationId?: string;
  workspaceId?: string | null;
  surface: string;
  kind: string;
  actorType?: string;
  actorUserId?: string | null;
  approvedByUserId?: string | null;
  outcome?: string;
  createdAt: Date;
};

async function seedActivities(
  database: NodePgDatabase,
  rows: readonly ActivitySeed[],
): Promise<void> {
  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-bob", name: "Bob", email: "bob@example.com" },
  ]);
  await database.insert(workspace).values({
    id: "ws-1",
    organizationId: "org-1",
    name: "Alpha",
    docRoomId: "doc-room-1",
  });
  await database.insert(workspaceActivity).values(
    rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId ?? "org-1",
      workspaceId: row.workspaceId === undefined ? "ws-1" : row.workspaceId,
      surface: row.surface,
      kind: row.kind,
      actorType: row.actorType ?? "PERSON",
      actorUserId: row.actorUserId === undefined ? "user-ada" : row.actorUserId,
      approvedByUserId: row.approvedByUserId ?? null,
      outcome: row.outcome ?? "SUCCEEDED",
      createdAt: row.createdAt,
    })),
  );
}

beforeEach(async () => {
  database = await testDatabase();
  store = activityStores(database);
});

describe("the activity store", () => {
  it("filters by organization, surfaces, actor, agent and outcome in SQL", async () => {
    await seedActivities(database, [
      {
        id: "act-match",
        surface: "DOC",
        kind: "doc_saved",
        actorType: "AGENT",
        actorUserId: "user-ada",
        approvedByUserId: "user-bob",
        outcome: "REFUSED",
        createdAt: new Date("2026-11-20T10:00:00.000Z"),
      },
      {
        id: "act-person",
        surface: "DOC",
        kind: "doc_saved",
        actorType: "PERSON",
        actorUserId: "user-ada",
        outcome: "REFUSED",
        createdAt: new Date("2026-11-20T11:00:00.000Z"),
      },
      {
        id: "act-succeeded",
        surface: "DOC",
        kind: "doc_saved",
        actorType: "AGENT",
        actorUserId: "user-ada",
        outcome: "SUCCEEDED",
        createdAt: new Date("2026-11-20T12:00:00.000Z"),
      },
      {
        id: "act-other-surface",
        surface: "WORKSPACE",
        kind: "CREATED",
        actorType: "AGENT",
        actorUserId: "user-ada",
        outcome: "REFUSED",
        createdAt: new Date("2026-11-20T13:00:00.000Z"),
      },
      {
        id: "act-other-org",
        organizationId: "org-2",
        surface: "DOC",
        kind: "doc_saved",
        actorType: "AGENT",
        actorUserId: "user-ada",
        outcome: "REFUSED",
        createdAt: new Date("2026-11-20T14:00:00.000Z"),
      },
    ]);

    const result = await store.list({
      organizationId: "org-1",
      surface: ["DOC", "CANVAS"],
      actor: "user-ada",
      agentOnly: true,
      outcome: "REFUSED",
    });

    expect(result.total).toBe(1);
    expect(result.entries.map((entry) => entry.id)).toEqual(["act-match"]);
    expect(result.entries[0]).toMatchObject({
      surface: "DOC",
      actorType: "AGENT",
      actorName: "Ada",
      approverName: "Bob",
      outcome: "REFUSED",
      workspaceName: "Alpha",
    });
    expect(result.nextCursor).toBeNull();
  });

  it("pages newest first and continues with the cursor", async () => {
    await seedActivities(database, [
      {
        id: "act-old",
        surface: "WORKSPACE",
        kind: "CREATED",
        createdAt: new Date("2026-11-20T09:00:00.000Z"),
      },
      {
        id: "act-middle",
        surface: "DOC",
        kind: "doc_saved",
        createdAt: new Date("2026-11-20T10:00:00.000Z"),
      },
      {
        id: "act-new",
        surface: "CANVAS",
        kind: "canvas_saved",
        createdAt: new Date("2026-11-20T11:00:00.000Z"),
      },
    ]);

    const first = await store.list({ organizationId: "org-1", limit: 2 });

    expect(first.total).toBe(3);
    expect(first.entries.map((entry) => entry.id)).toEqual(["act-new", "act-middle"]);
    expect(first.nextCursor).not.toBeNull();
    if (first.nextCursor === null) throw new Error("expected a next cursor");

    const second = await store.list({
      organizationId: "org-1",
      limit: 2,
      cursor: first.nextCursor,
    });

    expect(second.total).toBe(3);
    expect(second.entries.map((entry) => entry.id)).toEqual(["act-old"]);
    expect(second.nextCursor).toBeNull();
  });

  it("pages rows that share createdAt without repeats or gaps", async () => {
    const sameTime = new Date("2026-11-20T10:00:00.000Z");
    await seedActivities(database, [
      { id: "act-a", surface: "WORKSPACE", kind: "workspace_create", createdAt: sameTime },
      { id: "act-b", surface: "DOC", kind: "doc_saved", createdAt: sameTime },
      { id: "act-c", surface: "CANVAS", kind: "canvas_saved", createdAt: sameTime },
    ]);

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 4; page += 1) {
      const result = await store.list({ organizationId: "org-1", limit: 1, cursor });
      seen.push(...result.entries.map((entry) => entry.id));
      if (result.nextCursor === null) break;
      cursor = result.nextCursor;
    }

    expect(seen).toEqual(["act-c", "act-b", "act-a"]);
  });

  it("returns no rows for an unknown surface or outcome", async () => {
    await seedActivities(database, [
      {
        id: "act-1",
        surface: "DOC",
        kind: "doc_saved",
        createdAt: new Date("2026-11-20T10:00:00.000Z"),
      },
    ]);

    await expect(store.list({ organizationId: "org-1", surface: "NOPE" })).resolves.toEqual({
      entries: [],
      nextCursor: null,
      total: 0,
    });
    await expect(store.list({ organizationId: "org-1", outcome: "NOPE" })).resolves.toEqual({
      entries: [],
      nextCursor: null,
      total: 0,
    });
  });
});
