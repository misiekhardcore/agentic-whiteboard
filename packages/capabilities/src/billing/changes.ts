import { CHANGE_KEYS, ORGANIZATION_TOPIC_PREFIX } from "@v2/contracts";
import type { ChangeBatch } from "@v2/contracts";

import type { BillingOwner } from "./types";

export function creditsChangeBatches(owner: BillingOwner): ChangeBatch[] {
  const topic = `${ORGANIZATION_TOPIC_PREFIX}${owner.ownerId}`;

  return [{ topic, keys: [CHANGE_KEYS.credits] }];
}
