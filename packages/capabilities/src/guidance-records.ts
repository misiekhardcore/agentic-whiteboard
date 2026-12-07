import type { GuidanceRecord } from "@v2/contracts";

import { capabilities } from "./registry";

export type GuidanceCapabilityRecord = { name: string; record: GuidanceRecord };

/**
 * Every guidance record in registry order; the capabilities declare them. It
 * lives beside the registry rather than in `guidance.ts` so the treatment the
 * kernel applies never imports the registry back into a capability module.
 */
export function guidanceRecords(): GuidanceCapabilityRecord[] {
  return capabilities.flatMap((capability) =>
    capability.guidance === undefined
      ? []
      : [{ name: capability.name, record: capability.guidance }],
  );
}
