import { createRateLimitStore } from "@v2/db";
import type { RateLimitStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: RateLimitStore | null = null;

export function rateLimitStore(): RateLimitStore {
  if (cached !== null) return cached;

  cached = createRateLimitStore(databaseHandle);
  return cached;
}
