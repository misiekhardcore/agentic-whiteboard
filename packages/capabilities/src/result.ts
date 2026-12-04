import { RoomOwnerError } from "@v2/contracts";
import type { Refusal, RefusalCode, Success } from "@v2/contracts";

export function success<Output extends object>(payload: Output): Success<Output> {
  return { ok: true, ...payload };
}

export function refusal(
  code: RefusalCode,
  error: string,
  extra: Omit<Refusal, "ok" | "code" | "error"> = {},
): Refusal {
  return { ok: false, code, error, ...extra };
}

/**
 * A write the room owner refused is a value the caller can read and retry. The
 * owner's code is the public vocabulary, except that a room which is not there
 * is a surface that is unavailable: the capability already authorized the
 * resource the room holds.
 */
export function roomRefusal(error: unknown, surface: "canvas" | "document"): Refusal {
  if (error instanceof RoomOwnerError) {
    switch (error.code) {
      case "invalid-input":
        return refusal("invalid-input", error.message);
      case "read-only":
        return refusal(
          "read-only",
          `This workspace is archived and the ${surface} refuses writes.`,
        );
      case "not-found":
      case "conflict":
      case "unavailable":
        return refusal("unavailable", `The ${surface} is unavailable right now.`);
    }
  }

  return refusal("unavailable", `The ${surface} could not be written right now.`);
}
