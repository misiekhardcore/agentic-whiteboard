import type { Refusal } from "@v2/contracts";

import { refusal } from "./result";

/**
 * A write the identity provider refused, in the terms the interface needs. The
 * app's gateway maps a provider error to one of these, so the capability can
 * answer a sentence instead of a stack trace.
 */
export class AccountActionError extends Error {
  readonly code: "invalid-input" | "conflict" | "unavailable";

  constructor(code: "invalid-input" | "conflict" | "unavailable", message: string) {
    super(message);
    this.name = "AccountActionError";
    this.code = code;
  }
}

/** A provider write that failed is a value the caller can read and retry. */
export function accountRefusal(error: unknown): Refusal {
  if (error instanceof AccountActionError) {
    return refusal(error.code, error.message);
  }

  return refusal("unavailable", "That change could not be saved right now. Try again.");
}
