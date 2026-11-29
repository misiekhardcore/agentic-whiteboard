import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { afterEach, expect, it } from "vitest";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

const clients: PGlite[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

/** Migrations are plain SQL; the test executes them in order so it can stop at billing. */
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

async function billingMigration(): Promise<string> {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const billing = files.find((name) => name.startsWith("0007_billing"));

  if (billing === undefined) {
    throw new Error("the 0007_billing migration is missing");
  }

  return billing;
}

type Row = { owner_type: string; owner_id: string; plan_id: string; seats: number };

async function entitlements(client: PGlite): Promise<Row[]> {
  const result = await client.query<Row>(
    "select owner_type, owner_id, plan_id, seats from entitlement order by owner_type, owner_id",
  );
  return result.rows;
}

it("gives every existing and every new account the free plan, once", async () => {
  const billing = await billingMigration();
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const before = files.filter((name) => name < billing);
  const client = new PGlite();
  clients.push(client);

  // The rows that already exist when the billing slice ships.
  await apply(client, before);
  await client.exec(
    `insert into "user" (id, name, email) values ('user-old', 'Old person', 'old@example.com')`,
  );
  await client.exec(
    `insert into organization (id, name, slug) values ('org-old', 'Old org', 'old-org')`,
  );

  await apply(client, [billing]);

  expect(await entitlements(client)).toEqual([
    { owner_type: "organization", owner_id: "org-old", plan_id: "free", seats: 1 },
    { owner_type: "person", owner_id: "user-old", plan_id: "free", seats: 1 },
  ]);

  // A brand-new person and organization get the same default without the
  // identity code naming billing.
  await client.exec(
    `insert into "user" (id, name, email) values ('user-new', 'New person', 'new@example.com')`,
  );
  await client.exec(
    `insert into organization (id, name, slug) values ('org-new', 'New org', 'new-org')`,
  );

  expect(await entitlements(client)).toHaveLength(4);

  // Re-running the backfill is a no-op, not a second grant.
  const backfill = (await statements(billing)).filter((statement) =>
    statement.startsWith("INSERT INTO entitlement"),
  );
  for (const statement of backfill) {
    await client.exec(statement);
  }

  expect(await entitlements(client)).toHaveLength(4);

  const missing = await client.query<{ count: number }>(
    `select count(*)::int as count
       from "user" u
       left join entitlement e on e.owner_type = 'person' and e.owner_id = u.id
      where e.owner_id is null`,
  );
  expect(missing.rows[0]?.count).toBe(0);

  const organizationsMissing = await client.query<{ count: number }>(
    `select count(*)::int as count
       from organization o
       left join entitlement e on e.owner_type = 'organization' and e.owner_id = o.id
      where e.owner_id is null`,
  );
  expect(organizationsMissing.rows[0]?.count).toBe(0);
});
