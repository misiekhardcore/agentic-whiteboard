import { beforeEach, describe, expect, it } from "vitest";

import type { DatabaseSource } from "./database";
import { createOrganizationStore } from "./organization-store";
import type { OrganizationStore } from "./organization-store";
import { member, organization, user } from "./schema";
import { testDatabase } from "./test-support/database";
import type { TestDatabase } from "./test-support/database";

function source(database: TestDatabase): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

let database: TestDatabase;
let store: OrganizationStore;

beforeEach(async () => {
  database = await testDatabase();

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
    const personal = await store.view({ userId: "user-bob", organizationId: "user-bob" });

    expect(personal).toMatchObject({
      organization: { id: "user-bob", personal: true },
      role: "owner",
      owned: [],
      members: [],
      invitations: [],
    });
    expect(personal?.memberOf.map((row) => row.id)).toEqual(["org-1"]);
  });

  it("lists a shared organization the person owns, without their personal one", async () => {
    const shared = await store.view({ userId: "user-ada", organizationId: "org-1" });

    if (shared === null) throw new Error("expected the shared organization to be found");
    expect(shared.organization).toMatchObject({ id: "org-1", personal: false });
    expect(shared.owned.map((row) => row.id)).toEqual(["org-1"]);
    expect(shared.memberOf).toEqual([]);
    expect(shared.members.map((row) => row.userId).sort()).toEqual(["user-ada", "user-bob"]);
  });
});
