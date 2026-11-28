import { createIdentityStore } from "@v2/db";
import type { IdentityStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: IdentityStore | null = null;

/**
 * The identity reads outside better-auth's own API.
 *
 * One store for the process, built on first use, over the process's one
 * connection pool: a request that resolved its actor used to open a fresh pool,
 * and a page render asks on every request, so the connections piled up until the
 * database refused them.
 */
export function identityStore(): IdentityStore {
  if (cached !== null) return cached;

  cached = createIdentityStore(databaseHandle);
  return cached;
}
