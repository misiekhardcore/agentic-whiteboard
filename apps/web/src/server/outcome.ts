import type { RefusalCode, Result } from "@v2/contracts";

export type ServerOutcome<Value> =
  { state: "ready"; value: Value } | { state: "refused"; code: RefusalCode; message: string };

export async function capabilityOutcome<Output extends Record<string, unknown>>(
  result: Promise<Result<Output>>,
): Promise<ServerOutcome<Output>> {
  const answer = await result;
  return answer.ok
    ? { state: "ready", value: answer }
    : { state: "refused", code: answer.code, message: answer.error };
}
