import { createBillingStore } from "@v2/db";
import type { BillingStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: BillingStore | null = null;

/** The billing rows, over the process's one connection pool. */
export function billingStore(): BillingStore {
  if (cached !== null) return cached;

  cached = createBillingStore(databaseHandle);
  return cached;
}
