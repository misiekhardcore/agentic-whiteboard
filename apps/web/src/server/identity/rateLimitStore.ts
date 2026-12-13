import type { RateLimitStore } from "@v2/db";
import { createRateLimitStore } from "@v2/db";

import { readAppConfig } from "../config/appConfig";

let cached: RateLimitStore | null = null;

export function rateLimitStore(): RateLimitStore {
  if (cached !== null) return cached;

  cached = createRateLimitStore(readAppConfig().redisUrl);
  return cached;
}
