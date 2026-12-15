import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AgentDatabase } from "./agent-store";
import { billingStores } from "./billing-store";
import type { BillingStore } from "./billing-store";
import { creditStores } from "./credits-store";
import type { CreditStores } from "./credits-store";
import { creditUsage, entitlement, member, organization, user } from "./schema";

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;
let store: BillingStore;
let credits: CreditStores;
let memberId = "";

const owner = { ownerType: "person" as const, ownerId: "user-ada" };
const PERIOD = {
  start: new Date("2026-12-01T00:00:00Z"),
  end: new Date("2027-01-01T00:00:00Z"),
};

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values({ id: "user-ada", name: "Ada", email: "ada@example.com" });
  await database
    .insert(organization)
    .values({ id: "user-ada", name: "Ada", slug: "ada", personal: true })
    .onConflictDoNothing();
  const membership = (
    await database
      .select({ id: member.id })
      .from(member)
      .where(and(eq(member.organizationId, "user-ada"), eq(member.userId, "user-ada")))
      .limit(1)
  ).at(0);
  if (membership === undefined) throw new Error("The personal membership was not created.");
  memberId = membership.id;
  await database
    .insert(entitlement)
    .values({
      ownerType: "person",
      ownerId: "user-ada",
      planId: "free",
      seats: 1,
      periodStart: PERIOD.start,
      periodEnd: PERIOD.end,
    })
    .onConflictDoUpdate({
      target: [entitlement.ownerType, entitlement.ownerId],
      set: { planId: "free", seats: 1, periodStart: PERIOD.start, periodEnd: PERIOD.end },
    });
  await database.insert(creditUsage).values({
    memberId: membership.id,
    periodStart: PERIOD.start,
    used: 21,
    reserved: 0,
  });

  store = billingStores(database as unknown as AgentDatabase);
  credits = creditStores(database as unknown as AgentDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function entitlementOf(): Promise<{ planId: string; start: Date; end: Date } | null> {
  const records = await store.records(owner);
  const row = records.entitlement;
  if (row === null) return null;

  return { planId: row.planId, start: row.periodStart, end: row.periodEnd };
}

describe("granting a plan", () => {
  it("keeps the period it replaced when the plan changes before that period ends", async () => {
    await store.grantEntitlement({
      owner,
      planId: "pro",
      seats: 1,
      periodStart: "2026-12-12T00:00:00.000Z",
      periodEnd: "2027-01-12T00:00:00.000Z",
    });

    expect(await entitlementOf()).toEqual({
      planId: "pro",
      start: new Date("2026-12-01T00:00:00.000Z"),
      end: new Date("2027-01-12T00:00:00.000Z"),
    });
    expect(await credits.usage({ memberId, payer: owner, period: PERIOD })).toEqual({
      used: 21,
      reserved: 0,
    });
  });

  it("starts the new period once the old one has ended", async () => {
    await store.grantEntitlement({
      owner,
      planId: "pro",
      seats: 1,
      periodStart: "2027-01-05T00:00:00.000Z",
      periodEnd: "2027-02-05T00:00:00.000Z",
    });

    expect(await entitlementOf()).toEqual({
      planId: "pro",
      start: new Date("2027-01-05T00:00:00.000Z"),
      end: new Date("2027-02-05T00:00:00.000Z"),
    });
    expect(
      await credits.usage({
        memberId,
        payer: owner,
        period: {
          start: new Date("2027-01-05T00:00:00.000Z"),
          end: new Date("2027-02-05T00:00:00.000Z"),
        },
      }),
    ).toEqual({ used: 0, reserved: 0 });
  });

  it("starts the next period when the same plan renews", async () => {
    await store.grantEntitlement({
      owner,
      planId: "free",
      seats: 1,
      periodStart: "2026-12-20T00:00:00.000Z",
      periodEnd: "2027-01-20T00:00:00.000Z",
    });

    expect(await entitlementOf()).toEqual({
      planId: "free",
      start: new Date("2026-12-20T00:00:00.000Z"),
      end: new Date("2027-01-20T00:00:00.000Z"),
    });
  });
});
