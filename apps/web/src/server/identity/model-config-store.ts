import { createModelConfigStore } from "@v2/db";
import type { ModelConfigStore } from "@v2/db";

import { databaseHandle } from "../database";

let cached: ModelConfigStore | null = null;

export function modelConfigStore(): ModelConfigStore {
  if (cached !== null) return cached;

  cached = createModelConfigStore(databaseHandle);
  return cached;
}
