import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { rateLimitStores } from "./rate-limit-store";
import type { RateLimitDatabase, RateLimitStore } from "./rate-limit-store";

const clients: PGlite[] = [];
let database: ReturnType<typeof drizzle>;

beforeEach(async () => {
  const client = new PGlite();
  clients.push(client);
  database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

function store(): RateLimitStore {
  return rateLimitStores(database as unknown as RateLimitDatabase);
}

const rule = { action: "sign-in-address", key: "email:a@example.com", limit: 3, windowMs: 60_000 };

describe("the rate limit store", () => {
  it("shares one budget between two store instances", async () => {
    const first = store();
    const second = store();

    expect(await first.spend({ ...rule, now: 0 })).toEqual({ allowed: true });
    expect(await first.spend({ ...rule, now: 1_000 })).toEqual({ allowed: true });
    expect(await first.spend({ ...rule, now: 2_000 })).toEqual({ allowed: true });

    expect(await second.spend({ ...rule, now: 3_000 })).toEqual({
      allowed: false,
      retryAfterSeconds: 57,
    });
  });

  it("keys a budget by action so two flows do not spend one counter", async () => {
    const limits = store();

    expect(await limits.spend({ ...rule, limit: 1, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, action: "sign-up-address", limit: 1, now: 0 })).toEqual({
      allowed: true,
    });
    expect(await limits.spend({ ...rule, limit: 1, now: 0 })).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("keeps one key's attempts from spending another key's budget", async () => {
    const limits = store();

    expect(await limits.spend({ ...rule, limit: 1, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, key: "email:b@example.com", limit: 1, now: 0 })).toEqual({
      allowed: true,
    });
  });

  it("allows again once the window has passed", async () => {
    const limits = store();

    expect(await limits.spend({ ...rule, limit: 1, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, limit: 1, now: 30_000 })).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    expect(await limits.spend({ ...rule, limit: 1, now: 60_001 })).toEqual({ allowed: true });
  });

  it("never reports a retry window shorter than a second", async () => {
    const limits = store();

    await limits.spend({ ...rule, limit: 1, now: 0 });

    expect(await limits.spend({ ...rule, limit: 1, now: 59_900 })).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("forgets a key entirely so a long-idle address starts clean", async () => {
    const limits = store();

    await limits.spend({ ...rule, limit: 2, windowMs: 1_000, now: 0 });
    await limits.spend({ ...rule, limit: 2, windowMs: 1_000, now: 0 });

    expect(await limits.spend({ ...rule, limit: 2, windowMs: 1_000, now: 5_000 })).toEqual({
      allowed: true,
    });
    expect(await limits.spend({ ...rule, limit: 2, windowMs: 1_000, now: 5_000 })).toEqual({
      allowed: true,
    });
    expect(await limits.spend({ ...rule, limit: 2, windowMs: 1_000, now: 5_000 })).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });
});
