import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AgentDatabase } from "./agent-store";
import { creditStores } from "./credits-store";
import type { CreditStores } from "./credits-store";
import { agentRun, creditReservation, entitlement, user } from "./schema";

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;
let store: CreditStores;

const NOW = new Date("2026-12-11T12:00:00Z");
const inDays = (days: number): Date => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1_000);

const owner = { ownerType: "person", ownerId: "user-ada" };

const creditsFor = (tokens: number): number => Math.ceil(tokens / 1_000);

async function setUsage(used: number, reserved = 0): Promise<void> {
  await database
    .update(entitlement)
    .set({ creditsUsed: used, creditsReserved: reserved })
    .where(and(eq(entitlement.ownerType, owner.ownerType), eq(entitlement.ownerId, owner.ownerId)));
}

async function entitlementRow(): Promise<{ used: number; reserved: number }> {
  const rows = await database
    .select({ used: entitlement.creditsUsed, reserved: entitlement.creditsReserved })
    .from(entitlement)
    .where(and(eq(entitlement.ownerType, owner.ownerType), eq(entitlement.ownerId, owner.ownerId)));
  const row = rows.at(0);
  if (row === undefined) throw new Error("the free entitlement is missing");

  return { used: row.used, reserved: row.reserved };
}

beforeEach(async () => {
  const client = new PGlite();
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values({ id: "user-ada", name: "Ada", email: "ada@example.com" });
  await setUsage(0);

  store = creditStores(database as unknown as AgentDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the credit store", () => {
  it("reserves the grant only while the limit has room for it", async () => {
    await setUsage(52);

    const first = await store.reserve({ owner, runId: "run-1", credits: 5, limit: 60, now: NOW });
    const second = await store.reserve({ owner, runId: "run-2", credits: 5, limit: 60, now: NOW });

    expect(first).toEqual({ state: "reserved" });
    expect(second).toEqual({ state: "refused" });
    expect(await entitlementRow()).toEqual({ used: 52, reserved: 5 });
  });

  it("does not reserve twice for the same run", async () => {
    const input = { owner, runId: "run-1", credits: 5, limit: 60, now: NOW };

    expect(await store.reserve(input)).toEqual({ state: "reserved" });
    expect(await store.reserve(input)).toEqual({ state: "reserved" });
    expect(await entitlementRow()).toEqual({ used: 0, reserved: 5 });
  });

  it("settles once, releasing the reservation and charging what was used", async () => {
    await store.reserve({ owner, runId: "run-1", credits: 5, limit: 60, now: NOW });

    expect(await store.settle({ owner, runId: "run-1", credits: 3, now: NOW })).toBe(true);
    expect(await store.settle({ owner, runId: "run-1", credits: 3, now: NOW })).toBe(false);
    expect(await entitlementRow()).toEqual({ used: 3, reserved: 0 });
  });

  it("reconciles a run that died by releasing it and charging its reported tokens", async () => {
    await database.insert(agentRun).values({
      id: "run-dead",
      conversationId: "thread-1",
      messageId: "m-1",
      accountId: "user-ada",
      requestedByUserId: "user-ada",
      status: "interrupted",
      inputTokens: 2_500,
      outputTokens: 1_000,
    });
    await store.reserve({ owner, runId: "run-dead", credits: 5, limit: 60, now: NOW });

    const charged = await store.reconcile({ owner, now: NOW, creditsFor });

    expect(charged).toBe(4);
    expect(await entitlementRow()).toEqual({ used: 4, reserved: 0 });
  });

  it("keeps a paused approval's reservation until the run ends", async () => {
    await database.insert(agentRun).values({
      id: "run-paused",
      conversationId: "thread-1",
      messageId: "m-1",
      accountId: "user-ada",
      requestedByUserId: "user-ada",
      status: "awaiting_approval",
      inputTokens: 2_000,
    });
    await store.reserve({ owner, runId: "run-paused", credits: 5, limit: 60, now: NOW });

    expect(await store.reconcile({ owner, now: NOW, creditsFor })).toBe(0);
    expect(await entitlementRow()).toEqual({ used: 0, reserved: 5 });
  });

  it("takes its reservations with the entitlement that owns them", async () => {
    await store.reserve({ owner, runId: "run-1", credits: 5, limit: 60, now: NOW });
    await database
      .delete(entitlement)
      .where(
        and(eq(entitlement.ownerType, owner.ownerType), eq(entitlement.ownerId, owner.ownerId)),
      );

    expect(await database.select().from(creditReservation)).toHaveLength(0);
  });

  it("drops a reservation from a period that has already rolled over", async () => {
    await store.reserve({ owner, runId: "run-old", credits: 5, limit: 60, now: NOW });
    await database
      .update(entitlement)
      .set({ periodStart: inDays(1), periodEnd: inDays(31), creditsReserved: 0 })
      .where(
        and(eq(entitlement.ownerType, owner.ownerType), eq(entitlement.ownerId, owner.ownerId)),
      );

    expect(await store.settle({ owner, runId: "run-old", credits: 3, now: NOW })).toBe(true);
    expect(await entitlementRow()).toEqual({ used: 0, reserved: 0 });
  });
});
