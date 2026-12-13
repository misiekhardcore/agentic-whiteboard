import type { RateLimitOutcome, RateLimitStore } from "@v2/db";

export type WindowRule = {
  action: string;
  limit: number;
  windowMs: number;
};

export type LimitResult = RateLimitOutcome;

export type SlidingWindowLimiter = {
  check(key: string, now: number): Promise<LimitResult>;
};

export function createSlidingWindowLimiter(
  rule: WindowRule,
  store: Pick<RateLimitStore, "spend">,
): SlidingWindowLimiter {
  return {
    check: (key, now) =>
      store.spend({ action: rule.action, key, limit: rule.limit, windowMs: rule.windowMs, now }),
  };
}
