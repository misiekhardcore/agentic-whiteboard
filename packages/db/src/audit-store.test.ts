import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import type { AuditChange } from "@v2/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, describe, expect, it } from "vitest";

import { recordChange } from "./audit-store";
import { workspaceActivity } from "./schema";

const clients: PGlite[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function database() {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  const db = drizzle(client);

  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  return db;
}

function change(overrides: Partial<AuditChange> = {}): AuditChange {
  return {
    surface: "WORKSPACE",
    kind: "workspace.create",
    accountId: "account-1",
    workspaceId: "ws-1",
    targetSurfaceId: null,
    actorType: "PERSON",
    actorUserId: null,
    requestedByUserId: null,
    approvedByUserId: null,
    outcome: "SUCCEEDED",
    durationMs: 12,
    runId: null,
    proposalId: null,
    input: { name: "Activation", secret: "never stored" },
    summary: null,
    details: null,
    reverts: null,
    transactionId: null,
    ...overrides,
  };
}

describe("recordChange", () => {
  it("stores a hash of the input and never the input", async () => {
    const db = await database();

    await recordChange(db, change());
    await recordChange(db, change({ workspaceId: "ws-2" }));

    const [first, second] = await db.select().from(workspaceActivity);

    expect(first?.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(first)).not.toContain("never stored");
    expect(second?.inputHash).toBe(first?.inputHash);
  });

  it("stores a content summary with at most fifty ids and its total", async () => {
    const db = await database();
    const ids = Array.from({ length: 60 }, (_, index) => `block-${index}`);

    await recordChange(
      db,
      change({
        surface: "DOC",
        kind: "DOC_EDITED",
        targetSurfaceId: "doc-1",
        summary: { added: 60, modified: 0, removed: 0, ids, totalIds: 60 },
      }),
    );

    const [row] = await db.select().from(workspaceActivity);
    expect(row?.summary?.ids).toHaveLength(50);
    expect(row?.summary?.totalIds).toBe(60);
  });

  it("refuses a surface it does not know", async () => {
    const db = await database();

    await expect(
      recordChange(db, change({ surface: "DESK" as unknown as AuditChange["surface"] })),
    ).rejects.toThrow(/surface/i);
  });

  it("keeps rows whose workspace no longer exists", async () => {
    const db = await database();

    await recordChange(db, change({ workspaceId: "ws-deleted" }));

    const rows = await db
      .select()
      .from(workspaceActivity)
      .where(eq(workspaceActivity.workspaceId, "ws-deleted"));
    expect(rows).toHaveLength(1);
  });
});
