import type { RefusalCode } from "@v2/contracts";

export function statusOf(code: RefusalCode): number {
  switch (code) {
    case "not-found":
      return 404;
    case "read-only":
    case "forbidden":
      return 403;
    case "too-large":
      return 413;
    case "unsupported-type":
      return 415;
    case "conflict":
      return 409;
    case "unavailable":
      return 503;
    default:
      return 400;
  }
}
