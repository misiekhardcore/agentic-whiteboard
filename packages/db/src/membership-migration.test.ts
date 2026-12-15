import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterEach, expect, it } from "vitest";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const clients: PGlite[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function statements(file: string): Promise<string[]> {
  const sql = await readFile(join(migrationsFolder, file), "utf8");
  return sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function apply(client: PGlite, files: string[]): Promise<void> {
  for (const file of files) {
    for (const statement of await statements(file)) {
      await client.exec(statement);
    }
  }
}

async function creditMigration(): Promise<{ before: string[]; target: string }> {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const target = files.find((name) => name.startsWith("0015_membership"));
  if (target === undefined) throw new Error("the 0015_membership migration is missing");

  return { before: files.filter((name) => name < target), target };
}

it("links every credit row to a membership and gives a departed person one", async () => {
  const { before, target } = await creditMigration();
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);

  await apply(client, before);
  await client.exec(`
    insert into "user" (id, name, email) values
      ('user-ada', 'Ada', 'ada@example.com'),
      ('user-gone', 'Gone', 'gone@example.com');
    insert into organization (id, name, slug) values ('org-1', 'Shared', 'shared');
    insert into member (id, organization_id, user_id, role)
      values ('member-ada', 'org-1', 'user-ada', 'owner');
    insert into entitlement (owner_type, owner_id, plan_id, seats, period_start, period_end)
      values ('organization', 'org-1', 'team', 2, '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z')
      on conflict (owner_type, owner_id) do nothing;
    insert into credit_usage (owner_type, owner_id, user_id, period_start, used, reserved)
      values
        ('organization', 'org-1', 'user-ada', '2026-12-01T00:00:00Z', 7, 0),
        ('organization', 'org-1', 'user-gone', '2026-12-01T00:00:00Z', 3, 0);
  `);

  await apply(client, [target]);

  const usage = await client.query<{ member_id: string; used: number }>(
    `select member_id, used from credit_usage order by used`,
  );
  expect(usage.rows).toEqual([
    { member_id: "member_revoked_org-1_user-gone", used: 3 },
    { member_id: "member-ada", used: 7 },
  ]);

  const gone = await client.query<{ user_id: string; role: string; revoked_at: string }>(
    `select user_id, role, revoked_at
       from member
      where user_id = 'user-gone' and organization_id = 'org-1'`,
  );
  expect(gone.rows).toHaveLength(1);
  expect(gone.rows[0]).toMatchObject({ user_id: "user-gone", role: "member" });
  expect(gone.rows[0]?.revoked_at).not.toBeNull();

  const missing = await client.query<{ count: number }>(
    `select count(*)::int as count from credit_usage where member_id is null`,
  );
  expect(missing.rows[0]?.count).toBe(0);
});
