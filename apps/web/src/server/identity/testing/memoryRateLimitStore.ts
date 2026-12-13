import type { RateLimitStore } from "@v2/db";

export function createMemoryRateLimitStore(): RateLimitStore {
  const attempts = new Map<string, number[]>();

  return {
    spend({ action, key, limit, windowMs, now }) {
      const name = `${action}\u0000${key}`;
      const cutoff = now - windowMs;
      const recent = (attempts.get(name) ?? []).filter((at) => at > cutoff);

      if (recent.length >= limit) {
        attempts.set(name, recent);
        const oldest = recent[0] ?? now;
        return Promise.resolve({
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1_000)),
        });
      }

      recent.push(now);
      attempts.set(name, recent);
      return Promise.resolve({ allowed: true });
    },

    close() {
      return Promise.resolve();
    },
  };
}
