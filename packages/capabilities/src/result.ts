import { RoomOwnerError } from "@v2/contracts";
import type { Refusal, RefusalCode, Success } from "@v2/contracts";

export function success<Output extends Record<string, unknown>>(payload: Output): Success<Output> {
  return { ok: true, ...payload };
}

type RefusalExtra = Omit<Refusal, "ok" | "code" | "error">;
type FieldRefusalExtra = Omit<RefusalExtra, "fieldErrors">;

const FALLBACK_FIELD_REFUSAL = "Check the details and try again.";

export function refusal(code: RefusalCode, error: string, extra?: RefusalExtra): Refusal;
export function refusal(
  code: RefusalCode,
  fieldErrors: Record<string, string>,
  extra?: FieldRefusalExtra,
): Refusal;
export function refusal(
  code: RefusalCode,
  errorOrFieldErrors: string | Record<string, string>,
  extra: RefusalExtra = {},
): Refusal {
  if (typeof errorOrFieldErrors === "string") {
    return { ok: false, code, error: errorOrFieldErrors, ...extra };
  }

  return {
    ok: false,
    code,
    error: Object.values(errorOrFieldErrors)[0] ?? FALLBACK_FIELD_REFUSAL,
    ...extra,
    fieldErrors: errorOrFieldErrors,
  };
}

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
