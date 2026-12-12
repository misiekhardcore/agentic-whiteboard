import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AgentDatabase } from "./agent-store";
import { creditStores } from "./credits-store";
import type { CreditStores } from "./credits-store";
import {
  agentRun,
  creditReservation,
  creditUsage,
  entitlement,
  organization,
  user,
} from "./schema";

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;
let store: CreditStores;

const NOW = new Date("2026-12-11T12:00:00Z");
const inDays = (days: number): Date => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1_000);
const PERIOD = { start: new Date("2026-12-01T00:00:00Z"), end: inDays(20) };

const payer = { ownerType: "organization", ownerId: "org-1" };

const creditsFor = (tokens: number): number => Math.ceil(tokens / 1_000);

async function grantEntitlement(ownerType: string, ownerId: string): Promise<void> {
  await database
    .insert(entitlement)
    .values({
      ownerType,
      ownerId,
      planId: ownerType === "organization" ? "team" : "free",
      seats: 1,
      periodStart: PERIOD.start,
      periodEnd: PERIOD.end,
    })
    .onConflictDoNothing();
}

async function insertRun(id: string, status: string, inputTokens = 0, outputTokens = 0) {
  await database.insert(agentRun).values({
    id,
    conversationId: "thread-1",
    messageId: `m-${id}`,
    accountId: "org-1",
    requestedByUserId: "user-ada",
    status,
    inputTokens,
    outputTokens,
  });
}

async function spent(spenderId: string, used: number): Promise<void> {
  await database.insert(creditUsage).values({
    ownerType: payer.ownerType,
    ownerId: payer.ownerId,
    userId: spenderId,
    periodStart: PERIOD.start,
    used,
    reserved: 0,
  });
}

beforeEach(async () => {
  const client = new PGlite();
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values([
    { id: "user-ada", name: "Ada", email: "ada@example.com" },
    { id: "user-bob", name: "Bob", email: "bob@example.com" },
  ]);
  await database
    .insert(organization)
    .values({ id: "org-1", name: "Demo", slug: "demo" })
    .onConflictDoNothing();
  await grantEntitlement("organization", "org-1");

  store = creditStores(database as unknown as AgentDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the credit usage counter", () => {
  it("counts a reservation against the person who spends, not the account that pays", async () => {
    const reserved = await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-ada",
      credits: 5,
      limit: 1500,
      now: NOW,
    });

    expect(reserved).toEqual({ state: "reserved" });
    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 0,
      reserved: 5,
    });
    expect(await store.usage({ spenderId: "user-bob", payer, period: PERIOD })).toEqual({
      used: 0,
      reserved: 0,
    });
  });

  it("settles one person's run without moving a teammate's figure", async () => {
    for (const [spenderId, runId] of [
      ["user-ada", "run-ada"],
      ["user-bob", "run-bob"],
    ] as const) {
      await store.reserve({
        spenderId,
        payer,
        period: PERIOD,
        runId,
        credits: 5,
        limit: 1500,
        now: NOW,
      });
    }

    expect(await store.settle({ runId: "run-ada", credits: 3, now: NOW })).toBe(true);

    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 3,
      reserved: 0,
    });
    expect(await store.usage({ spenderId: "user-bob", payer, period: PERIOD })).toEqual({
      used: 0,
      reserved: 5,
    });
  });

  it("takes one reservation and one refusal for two runs at one slot", async () => {
    const first = await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-1",
      credits: 5,
      limit: 5,
      now: NOW,
    });
    const second = await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-2",
      credits: 5,
      limit: 5,
      now: NOW,
    });

    expect(first).toEqual({ state: "reserved" });
    expect(second).toEqual({ state: "refused" });
    expect(await database.select().from(creditReservation)).toHaveLength(1);
  });

  it("gives every person the plan's whole allowance", async () => {
    await spent("user-ada", 10);

    expect(
      await store.reserve({
        spenderId: "user-ada",
        payer,
        period: PERIOD,
        runId: "run-ada",
        credits: 5,
        limit: 10,
        now: NOW,
      }),
    ).toEqual({ state: "refused" });

    expect(
      await store.reserve({
        spenderId: "user-bob",
        payer,
        period: PERIOD,
        runId: "run-bob",
        credits: 5,
        limit: 10,
        now: NOW,
      }),
    ).toEqual({ state: "reserved" });
  });

  it("does not reserve twice for the same run", async () => {
    const input = {
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-1",
      credits: 5,
      limit: 60,
      now: NOW,
    };

    expect(await store.reserve(input)).toEqual({ state: "reserved" });
    expect(await store.reserve(input)).toEqual({ state: "reserved" });
    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 0,
      reserved: 5,
    });
  });

  it("settles once, releasing the reservation and charging what was used", async () => {
    await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-1",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    expect(await store.settle({ runId: "run-1", credits: 3, now: NOW })).toBe(true);
    expect(await store.settle({ runId: "run-1", credits: 3, now: NOW })).toBe(false);
    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 3,
      reserved: 0,
    });
  });

  it("reconciles a run that died by charging its reported tokens", async () => {
    await insertRun("run-dead", "interrupted", 2_500, 1_000);
    await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-dead",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    expect(await store.reconcile({ spenderId: "user-ada", now: NOW, creditsFor })).toBe(4);
    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 4,
      reserved: 0,
    });
  });

  it("keeps a paused approval's reservation until the run ends", async () => {
    await insertRun("run-paused", "awaiting_approval", 2_000);
    await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-paused",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    expect(await store.reconcile({ spenderId: "user-ada", now: NOW, creditsFor })).toBe(0);
    expect(await store.usage({ spenderId: "user-ada", payer, period: PERIOD })).toEqual({
      used: 0,
      reserved: 5,
    });
  });

  it("starts a new period at zero without a reset write", async () => {
    await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-old",
      credits: 5,
      limit: 60,
      now: NOW,
    });
    await store.settle({ runId: "run-old", credits: 3, now: NOW });

    expect(
      await store.usage({
        spenderId: "user-ada",
        payer,
        period: { start: inDays(1), end: inDays(31) },
      }),
    ).toEqual({ used: 0, reserved: 0 });
    expect(await database.select().from(creditUsage)).toHaveLength(1);
  });

  it("keeps the payer on the reservation so the bill stays one row", async () => {
    await store.reserve({
      spenderId: "user-ada",
      payer,
      period: PERIOD,
      runId: "run-1",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    expect(await database.select().from(creditReservation)).toMatchObject([
      {
        runId: "run-1",
        ownerType: "organization",
        ownerId: "org-1",
        userId: "user-ada",
      },
    ]);
    expect(await database.select().from(creditUsage)).toMatchObject([
      {
        ownerType: "organization",
        ownerId: "org-1",
        userId: "user-ada",
        used: 0,
        reserved: 5,
      },
    ]);
  });

  it("cascades a person's usage and reservations when the user leaves", async () => {
    await store.reserve({
      spenderId: "user-bob",
      payer,
      period: PERIOD,
      runId: "run-bob",
      credits: 5,
      limit: 60,
      now: NOW,
    });

    await database.delete(user).where(eq(user.id, "user-bob"));

    expect(await database.select().from(creditReservation)).toHaveLength(0);
    expect(await database.select().from(creditUsage)).toHaveLength(0);
  });
});
