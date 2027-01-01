import { randomUUID } from "node:crypto";

import { createClient } from "redis";
import { afterEach, describe, expect, it } from "vitest";

import { createRateLimitStore } from "./rate-limit-store";
import type { RateLimitStore, RateLimitWindow } from "./rate-limit-store";

const url = process.env.REDIS_URL ?? "redis://127.0.0.1:63790";

const stores: RateLimitStore[] = [];

function store(): RateLimitStore {
  const created = createRateLimitStore(url);
  stores.push(created);
  return created;
}

function budget(overrides: Partial<RateLimitWindow> = {}): RateLimitWindow {
  return {
    action: `sign-in-address:${randomUUID()}`,
    key: "email:a@example.com",
    limit: 3,
    windowMs: 60_000,
    now: 0,
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(stores.splice(0).map((created) => created.close()));
});

describe("the rate limit store", () => {
  it("shares one budget between two store instances", async () => {
    const first = store();
    const second = store();
    const rule = budget();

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
    const rule = budget({ limit: 1 });

    expect(await limits.spend({ ...rule, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, action: `sign-up-address:${randomUUID()}` })).toEqual({
      allowed: true,
    });
    expect(await limits.spend({ ...rule, now: 0 })).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("keeps one key's attempts from spending another key's budget", async () => {
    const limits = store();
    const rule = budget({ limit: 1 });

    expect(await limits.spend({ ...rule, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, key: "email:b@example.com", now: 0 })).toEqual({
      allowed: true,
    });
  });

  it("allows again once the window has passed", async () => {
    const limits = store();
    const rule = budget({ limit: 1 });

    expect(await limits.spend({ ...rule, now: 0 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, now: 30_000 })).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    expect(await limits.spend({ ...rule, now: 60_001 })).toEqual({ allowed: true });
  });

  it("never reports a retry window shorter than a second", async () => {
    const limits = store();
    const rule = budget({ limit: 1 });

    await limits.spend({ ...rule, now: 0 });

    expect(await limits.spend({ ...rule, now: 59_900 })).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("forgets a key entirely so a long-idle address starts clean", async () => {
    const limits = store();
    const rule = budget({ limit: 2, windowMs: 1_000 });

    await limits.spend({ ...rule, now: 0 });
    await limits.spend({ ...rule, now: 0 });

    expect(await limits.spend({ ...rule, now: 5_000 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, now: 5_000 })).toEqual({ allowed: true });
    expect(await limits.spend({ ...rule, now: 5_000 })).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("never allows more attempts than the limit under a burst", async () => {
    const limits = store();
    const rule = budget({ limit: 20 });

    const answers = await Promise.all(Array.from({ length: 40 }, () => limits.spend(rule)));

    expect(answers.filter((answer) => answer.allowed)).toHaveLength(20);
  });

  it("expires a budget a window after its last attempt, so nothing has to prune it", async () => {
    const limits = store();
    const rule = budget({ limit: 2, windowMs: 600_000 });

    await limits.spend(rule);

    const client = createClient({ url });
    await client.connect();
    const seconds = await client.ttl(`rate-limit:${rule.action}:${rule.key}`);
    await client.quit();

    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(600);
  });

  it("rejects a spend it cannot make, and closes without a connection", async () => {
    const unreachable = createRateLimitStore("redis://127.0.0.1:63799");
    stores.push(unreachable);

    await expect(unreachable.spend(budget())).rejects.toThrow();
  });

  it("lets two clients from one budget reach the last slot once", async () => {
    const first = store();
    const second = store();
    const rule = budget({ limit: 1 });

    const answers = await Promise.all([
      first.spend({ ...rule, now: 0 }),
      second.spend({ ...rule, now: 0 }),
    ]);

    expect(answers.filter((answer) => answer.allowed)).toHaveLength(1);
  });
});
