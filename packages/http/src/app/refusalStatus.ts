import type { RefusalCode } from "@v2/contracts";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export const REFUSAL_STATUS = {
  "invalid-input": 400,
  "not-found": 404,
  "read-only": 403,
  forbidden: 403,
  conflict: 409,
  unavailable: 503,
  "too-large": 413,
  "limit-reached": 400,
  "unsupported-type": 415,
} as const satisfies Record<RefusalCode, ContentfulStatusCode>;
