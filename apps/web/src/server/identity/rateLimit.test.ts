import { describe, expect, it } from "vitest";

import { createSlidingWindowLimiter } from "./rateLimit";
import { createMemoryRateLimitStore } from "./testing/memoryRateLimitStore";

const rule = { action: "sign-in-address", limit: 3, windowMs: 60_000 };

describe("createSlidingWindowLimiter", () => {
  it("allows attempts up to the limit and refuses the next one", async () => {
    const limiter = createSlidingWindowLimiter(rule, createMemoryRateLimitStore());

    expect(await limiter.check("ip:1.2.3.4", 0)).toEqual({ allowed: true });
    expect(await limiter.check("ip:1.2.3.4", 1_000)).toEqual({ allowed: true });
    expect(await limiter.check("ip:1.2.3.4", 2_000)).toEqual({ allowed: true });
    expect(await limiter.check("ip:1.2.3.4", 3_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 57,
    });
  });

  it("shares one budget between two limiters over one store", async () => {
    const store = createMemoryRateLimitStore();
    const first = createSlidingWindowLimiter(rule, store);
    const second = createSlidingWindowLimiter(rule, store);

    expect(await first.check("email:a@example.com", 0)).toEqual({ allowed: true });
    expect(await second.check("email:a@example.com", 0)).toEqual({ allowed: true });
    expect(await first.check("email:a@example.com", 0)).toEqual({ allowed: true });

    expect(await second.check("email:a@example.com", 0)).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("keeps one key's attempts from spending another key's budget", async () => {
    const limiter = createSlidingWindowLimiter({ ...rule, limit: 1 }, createMemoryRateLimitStore());

    expect(await limiter.check("email:a@example.com", 0)).toEqual({ allowed: true });
    expect(await limiter.check("email:b@example.com", 0)).toEqual({ allowed: true });
    expect(await limiter.check("email:a@example.com", 0)).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("allows again once the window has passed", async () => {
    const limiter = createSlidingWindowLimiter({ ...rule, limit: 1 }, createMemoryRateLimitStore());

    expect(await limiter.check("email:a@example.com", 0)).toEqual({ allowed: true });
    expect(await limiter.check("email:a@example.com", 30_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    expect(await limiter.check("email:a@example.com", 60_001)).toEqual({ allowed: true });
  });

  it("never reports a retry window shorter than a second", async () => {
    const limiter = createSlidingWindowLimiter({ ...rule, limit: 1 }, createMemoryRateLimitStore());

    await limiter.check("ip:1.2.3.4", 0);

    expect(await limiter.check("ip:1.2.3.4", 59_900)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("forgets a key entirely so a long-idle address starts clean", async () => {
    const limiter = createSlidingWindowLimiter(
      { ...rule, limit: 2, windowMs: 1_000 },
      createMemoryRateLimitStore(),
    );

    await limiter.check("ip:1.2.3.4", 0);
    await limiter.check("ip:1.2.3.4", 0);

    expect(await limiter.check("ip:1.2.3.4", 5_000)).toEqual({ allowed: true });
    expect(await limiter.check("ip:1.2.3.4", 5_000)).toEqual({ allowed: true });
    expect(await limiter.check("ip:1.2.3.4", 5_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });
});
