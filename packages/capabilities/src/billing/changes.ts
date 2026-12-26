import { CHANGE_KEYS, ORGANIZATION_TOPIC_PREFIX, PERSON_TOPIC_PREFIX } from "@v2/contracts";
import type { ChangeBatch } from "@v2/contracts";

import type { BillingOwner } from "./types";

export function creditsChangeBatches(owner: BillingOwner): ChangeBatch[] {
  const topic =
    owner.ownerType === "person"
      ? `${PERSON_TOPIC_PREFIX}${owner.ownerId}`
      : `${ORGANIZATION_TOPIC_PREFIX}${owner.ownerId}`;

  return [{ topic, keys: [CHANGE_KEYS.credits] }];
}
