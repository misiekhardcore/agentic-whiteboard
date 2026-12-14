import { createProfileStore } from "@v2/db";
import type { ProfileStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: ProfileStore | null = null;

export function profileStore(): ProfileStore {
  if (cached !== null) return cached;

  cached = createProfileStore(databaseHandle);
  return cached;
}
