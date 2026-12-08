import type { Refusal } from "@v2/contracts";

import { refusal } from "./result";

export class AccountActionError extends Error {
  readonly code: "invalid-input" | "conflict" | "unavailable";

  constructor(code: "invalid-input" | "conflict" | "unavailable", message: string) {
    super(message);
    this.name = "AccountActionError";
    this.code = code;
  }
}

export function accountRefusal(error: unknown): Refusal {
  if (error instanceof AccountActionError) {
    return refusal(error.code, error.message);
  }

  return refusal("unavailable", "That change could not be saved right now. Try again.");
}
