import { createCreditStore } from "@v2/db";
import type { CreditStores } from "@v2/db";

import { databaseHandle } from "../database";

let cached: CreditStores | null = null;

export function creditStore(): CreditStores {
  if (cached !== null) return cached;

  cached = createCreditStore(databaseHandle);
  return cached;
}
