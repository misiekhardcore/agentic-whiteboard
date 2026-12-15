import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { agentStores } from "./agent-store";
import { createBillingStore } from "./billing-store";
import { creditStores } from "./credits-store";
import type { DatabaseSource } from "./database";
import { createOrganizationStore } from "./organization-store";
import { creditUsage, entitlement, member, organization, user } from "./schema";

const NOW = new Date("2026-12-11T12:00:00Z");
const PERIOD = { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2027-01-01T00:00:00Z") };
const PAYER = { ownerType: "organization", ownerId: "org-1" };

let database: ReturnType<typeof drizzle>;
const clients: PGlite[] = [];

function source(): DatabaseSource {
  return { database: database as never, pool: { end: () => Promise.resolve() } as never };
}

async function person(id: string, name: string): Promise<void> {
  await database.insert(user).values({ id, name, email: `${id}@example.com` });
}

async function membership(id: string, organizationId: string, userId: string, role: string) {
  await database.insert(member).values({ id, organizationId, userId, role });
}

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await person("user-ada", "Ada");
  await person("user-bob", "Bob");
  await database
    .insert(organization)
    .values({ id: "org-1", name: "Shared", slug: "shared" })
    .onConflictDoNothing();
  await membership("member-ada-shared", "org-1", "user-ada", "owner");
  await membership("member-bob-shared", "org-1", "user-bob", "member");
  await database
    .insert(entitlement)
    .values({
      ownerType: "organization",
      ownerId: "org-1",
      planId: "team",
      seats: 2,
      periodStart: PERIOD.start,
      periodEnd: PERIOD.end,
    })
    .onConflictDoUpdate({
      target: [entitlement.ownerType, entitlement.ownerId],
      set: { planId: "team", seats: 2 },
    });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("a revoked membership", () => {
  it("keeps the row, the spend and the reservation", async () => {
    const credits = creditStores(database as never);
    const organizations = createOrganizationStore(source());

    await credits.reserve({
      memberId: "member-bob-shared",
      payer: PAYER,
      period: PERIOD,
      runId: "run-bob",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    expect(
      await organizations.revoke({
        organizationId: "org-1",
        memberId: "member-bob-shared",
        now: NOW,
      }),
    ).toBe(true);

    const rows = await database.select().from(member).where(eq(member.id, "member-bob-shared"));
    expect(rows).toMatchObject([{ userId: "user-bob", revokedAt: NOW }]);

    expect(await credits.settle({ runId: "run-bob", credits: 4, now: NOW })).toBe(true);
    expect(
      await credits.usage({
        memberId: "member-bob-shared",
        payer: PAYER,
        period: PERIOD,
      }),
    ).toEqual({ used: 4, reserved: 0 });
  });

  it("grants no authority and holds no seat", async () => {
    const organizations = createOrganizationStore(source());
    const billing = createBillingStore(source());
    const agents = agentStores(database as never);

    await organizations.revoke({
      organizationId: "org-1",
      memberId: "member-bob-shared",
      now: NOW,
    });

    expect(
      await organizations.membership({ organizationId: "org-1", userId: "user-bob" }),
    ).toBeNull();
    expect(await agents.actorStillValid({ userId: "user-bob", accountId: "org-1" })).toBe(false);
    expect(
      (await organizations.view({ userId: "user-ada", accountId: "org-1" }))?.members.map(
        (row) => row.memberId,
      ),
    ).toEqual(["member-ada-shared"]);

    const account = await billing.account({ userId: "user-ada", accountId: "org-1" });
    expect(account).toMatchObject({ activeMembers: 1, memberId: "member-ada-shared" });
  });

  it("returns to the same row when the person is invited back", async () => {
    const organizations = createOrganizationStore(source());

    await organizations.revoke({
      organizationId: "org-1",
      memberId: "member-bob-shared",
      now: NOW,
    });

    expect(
      await organizations.restoreMembership({
        organizationId: "org-1",
        userId: "user-bob",
        role: "admin",
      }),
    ).toBe(true);

    expect(
      await organizations.membership({ organizationId: "org-1", userId: "user-bob" }),
    ).toMatchObject({ memberId: "member-bob-shared", role: "admin", personal: false });
    expect(
      await database
        .select()
        .from(creditUsage)
        .where(eq(creditUsage.memberId, "member-bob-shared")),
    ).toHaveLength(0);
  });

  it("never revokes the owner of a personal account", async () => {
    const organizations = createOrganizationStore(source());
    const rows = await database
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, "user-ada"), eq(member.userId, "user-ada")));
    const personalMember = rows.at(0)?.id ?? "";
    expect(personalMember).not.toBe("");

    expect(
      await organizations.revoke({
        organizationId: "user-ada",
        memberId: personalMember,
        now: NOW,
      }),
    ).toBe(false);
  });
});
