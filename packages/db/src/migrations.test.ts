import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { expect, it } from "vitest";

import { DEMO_WORKSPACE } from "./demo";
import { workspace } from "./schema";
import { migrationsFolder, testDatabase } from "./test-support/database";

it("applies the baseline migration to a fresh database", async () => {
  const database = await testDatabase();

  await database.insert(workspace).values(DEMO_WORKSPACE);

  const rows = await database.select().from(workspace).where(eq(workspace.id, DEMO_WORKSPACE.id));

  expect(rows).toHaveLength(1);
  expect(rows.at(0)?.name).toBe(DEMO_WORKSPACE.name);
  expect(rows.at(0)?.docRoomId).toBe(DEMO_WORKSPACE.docRoomId);
  expect(rows.at(0)?.archivedAt).toBeNull();
});

it("keeps migration journal timestamps strictly increasing", async () => {
  const journal = JSON.parse(
    await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8"),
  ) as {
    entries: { when: number; tag: string }[];
  };
  const times = journal.entries.map((entry) => entry.when);

  expect(times).toEqual([...times].sort((left, right) => left - right));
  expect(new Set(times).size).toBe(times.length);
});
