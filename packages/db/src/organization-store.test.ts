import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

function source(database: ReturnType<typeof drizzle>): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

import type { DatabaseSource } from "./database";
import { createOrganizationStore } from "./organization-store";
import type { OrganizationStore } from "./organization-store";
import { member, organization, user } from "./schema";

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;
let store: OrganizationStore;

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-bob", name: "Bob", email: "bob@example.com" },
  ]);
  await database.insert(organization).values({ id: "org-1", name: "Demo", slug: "demo" });
  await database.insert(member).values([
    { id: "member-ada-org", organizationId: "org-1", userId: "user-ada", role: "owner" },
    { id: "member-bob-org", organizationId: "org-1", userId: "user-bob", role: "member" },
  ]);

  store = createOrganizationStore(source(database));
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the organization store", () => {
  it("counts only shared organizations against the one-organization cap", async () => {
    expect(await store.facts("user-bob")).toEqual({
      emailVerified: false,
      ownedOrganizations: 0,
    });
    expect(await store.facts("user-ada")).toEqual({
      emailVerified: false,
      ownedOrganizations: 1,
    });
  });

  it("keeps the personal organization out of the owned and member-of lists", async () => {
    const personal = await store.view({ userId: "user-bob", accountId: "user-bob" });

    expect(personal).toMatchObject({
      account: { id: "user-bob", personal: true },
      role: "owner",
      owned: [],
      members: [],
      invitations: [],
    });
    expect(personal?.memberOf.map((row) => row.id)).toEqual(["org-1"]);
  });

  it("lists a shared organization the person owns, without their personal one", async () => {
    const shared = await store.view({ userId: "user-ada", accountId: "org-1" });

    if (shared === null) throw new Error("expected the shared account to be found");
    expect(shared.account).toMatchObject({ id: "org-1", personal: false });
    expect(shared.owned.map((row) => row.id)).toEqual(["org-1"]);
    expect(shared.memberOf).toEqual([]);
    expect(shared.members.map((row) => row.userId).sort()).toEqual(["user-ada", "user-bob"]);
  });
});
