import { createOrganizationStore } from "@v2/db";
import type { OrganizationStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: OrganizationStore | null = null;

export function organizationStore(): OrganizationStore {
  if (cached !== null) return cached;

  cached = createOrganizationStore(databaseHandle);
  return cached;
}
