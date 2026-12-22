import type { Refusal } from "@v2/contracts";

export function refusalError(refusal: Pick<Refusal, "code" | "error">): Error {
  return new Error(`[${refusal.code}] ${refusal.error}`);
}
