import { createSecretStore } from "@v2/db";
import type { SecretStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: SecretStore | null = null;

export function secretStore(): SecretStore {
  if (cached !== null) return cached;

  cached = createSecretStore(databaseHandle);
  return cached;
}
