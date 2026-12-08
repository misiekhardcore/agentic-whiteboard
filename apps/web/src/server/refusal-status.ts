import type { RefusalCode } from "@v2/contracts";

export function statusOf(code: RefusalCode): number {
  switch (code) {
    case "not-found":
      return 404;
    case "read-only":
    case "conflict":
      return 409;
    case "forbidden":
      return 403;
    case "unavailable":
      return 503;
    default:
      return 400;
  }
}
