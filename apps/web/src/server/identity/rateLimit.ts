export type WindowRule = {
  limit: number;
  windowMs: number;
};

export type LimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export type SlidingWindowLimiter = {
  check(key: string, now: number): LimitResult;
  reset(): void;
};

export function createSlidingWindowLimiter(rule: WindowRule): SlidingWindowLimiter {
  const attempts = new Map<string, number[]>();

  return {
    check(key, now) {
      const cutoff = now - rule.windowMs;
      const recent = (attempts.get(key) ?? []).filter((at) => at > cutoff);

      if (recent.length >= rule.limit) {
        attempts.set(key, recent);
        const oldest = recent[0] ?? now;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1_000));
        return { allowed: false, retryAfterSeconds };
      }

      recent.push(now);
      attempts.set(key, recent);
      return { allowed: true };
    },
    reset() {
      attempts.clear();
    },
  };
}
