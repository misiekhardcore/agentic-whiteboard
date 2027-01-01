import type { Refusal } from "@v2/contracts";

import { refusal } from "./result";

export class OrganizationActionError extends Error {
  readonly code: "invalid-input" | "conflict" | "unavailable";

  constructor(code: "invalid-input" | "conflict" | "unavailable", message: string) {
    super(message);
    this.name = "OrganizationActionError";
    this.code = code;
  }
}

export function organizationRefusal(error: unknown): Refusal {
  if (error instanceof OrganizationActionError) {
    return refusal(error.code, error.message);
  }

  return refusal("unavailable", "That change could not be saved right now. Try again.");
}
