import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, describe, expect, it } from "vitest";

import { createBillingStore } from "./billing-store";
import type { DatabaseSource } from "./database";
import { entitlement, member, organization, user } from "./schema";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

const clients: PGlite[] = [];
const people = [
  { id: "user-ada", name: "Ada", email: "ada@example.com" },
  { id: "user-bob", name: "Bob", email: "bob@example.com" },
];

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

async function migrations(): Promise<string[]> {
  return (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
}

async function personalMigration(): Promise<string> {
  const found = (await migrations()).find((name) => name.startsWith("0015_membership"));
  if (found === undefined) throw new Error("the membership history migration is missing");
  return found;
}

async function open(): Promise<{ database: ReturnType<typeof drizzle> }> {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  const database = drizzle(client);
  await migrate(database, { migrationsFolder });
  return { database };
}

function source(database: ReturnType<typeof drizzle>): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

async function plansOf(database: ReturnType<typeof drizzle>, ownerId: string): Promise<string[]> {
  const rows = await database.select().from(entitlement).where(eq(entitlement.ownerId, ownerId));
  return rows.map((row) => `${row.ownerType}:${row.planId}`).sort();
}

describe("a personal account is a one-person organization", () => {
  it("creates the organization and its owner membership with the person", async () => {
    const { database } = await open();

    await database.insert(user).values(people[0] as (typeof people)[number]);

    expect(
      await database.select().from(organization).where(eq(organization.id, "user-ada")),
    ).toMatchObject([{ id: "user-ada", name: "Ada", slug: "user-ada", personal: true }]);

    expect(await database.select().from(member)).toMatchObject([
      { organizationId: "user-ada", userId: "user-ada", role: "owner" },
    ]);

    expect(await plansOf(database, "user-ada")).toEqual(["person:free"]);
  });

  it("gives one organization and one plan row per person", async () => {
    const { database } = await open();

    await database.insert(user).values(people);

    const rows = await database.select().from(organization);
    expect(rows.map((row) => row.id).sort()).toEqual(["user-ada", "user-bob"]);
    expect(await database.select().from(member)).toHaveLength(2);
    expect(await plansOf(database, "user-ada")).toEqual(["person:free"]);
    expect(await plansOf(database, "user-bob")).toEqual(["person:free"]);
  });

  it("leaves a shared organization on its own plan", async () => {
    const { database } = await open();

    await database.insert(user).values(people[0] as (typeof people)[number]);
    await database.insert(organization).values({ id: "org-1", name: "Demo", slug: "demo" });

    expect(await plansOf(database, "org-1")).toEqual(["organization:free"]);
    expect(await plansOf(database, "user-ada")).toEqual(["person:free"]);
  });

  it("backfills the organization and the membership for a person who predates it", async () => {
    const client = new PGlite({ extensions: { vector } });
    clients.push(client);
    const migration = await personalMigration();
    const before = (await migrations()).filter((name) => name < migration);
    await apply(client, before);

    await client.exec(
      `insert into "user" (id, name, email) values ('user-old', 'Old person', 'old@example.com')`,
    );

    await apply(client, [migration]);

    const organizations = await client.query<{ id: string; personal: boolean; slug: string }>(
      "select id, slug, personal from organization where id = 'user-old'",
    );
    expect(organizations.rows).toEqual([{ id: "user-old", slug: "user-old", personal: true }]);

    const members = await client.query<{ organization_id: string; role: string }>(
      "select organization_id, role from member where user_id = 'user-old'",
    );
    expect(members.rows).toEqual([{ organization_id: "user-old", role: "owner" }]);

    const plans = await client.query<{ owner_type: string }>(
      "select owner_type from entitlement where owner_id = 'user-old' order by owner_type",
    );
    expect(plans.rows).toEqual([{ owner_type: "person" }]);
  });
});

describe("the billing owner of a personal account", () => {
  it("reads the personal organization as the person's own plan", async () => {
    const { database } = await open();
    await database.insert(user).values(people[0] as (typeof people)[number]);

    const store = createBillingStore(source(database));
    expect(await store.account({ userId: "user-ada", accountId: "user-ada" })).toEqual({
      ownerType: "person",
      ownerId: "user-ada",
      name: "Ada",
      personal: true,
      role: null,
      activeMembers: 1,
      memberId: "member_personal_user-ada",
    });
  });

  it("finds no account when the person is not a member of the shared one", async () => {
    const { database } = await open();
    await database.insert(user).values(people[0] as (typeof people)[number]);
    await database.insert(organization).values({ id: "org-1", name: "Demo", slug: "demo" });

    const store = createBillingStore(source(database));
    expect(await store.account({ userId: "user-ada", accountId: "org-1" })).toBeNull();
  });
});
