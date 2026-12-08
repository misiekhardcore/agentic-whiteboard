import { createIdentityStore } from "@v2/db";
import type { IdentityStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: IdentityStore | null = null;

export function identityStore(): IdentityStore {
  if (cached !== null) return cached;

  cached = createIdentityStore(databaseHandle);
  return cached;
}
