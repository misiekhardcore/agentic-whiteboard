import type { InputSchema, Refusal } from "@v2/contracts";

import type { CapabilityContext } from "./context";
import { inputFieldErrors } from "./internals";
import type { AllPorts, PortContext } from "./ports";
import { narrowedContext } from "./ports";
import { refusal } from "./result";

const PREPARED_CALL = Symbol("prepared-call");

export type PreparedCall = {
  [PREPARED_CALL]: true;
  args: unknown;
  row: unknown;
};

export function preparedCall(args: unknown, row: unknown): PreparedCall {
  return { [PREPARED_CALL]: true, args, row };
}

export function isPreparedCall(value: unknown): value is PreparedCall {
  return typeof value === "object" && value !== null && PREPARED_CALL in value;
}

export type Authorization = PreparedCall | Refusal;

type AuthorizableCapability<Input, Resource, Ports extends AllPorts> = {
  input: InputSchema<Input>;
  ports: Ports;
  authorize?: (
    context: PortContext<Ports>,
    input: Input,
  ) => Promise<Resource | null> | Resource | null;
};

export async function authorizeCall<Input, Resource, Ports extends AllPorts = AllPorts>(
  capability: AuthorizableCapability<Input, Resource, Ports>,
  context: CapabilityContext,
  raw: unknown,
): Promise<Authorization> {
  const parsed = capability.input.safeParse(raw);

  if (!parsed.success) {
    return refusal("invalid-input", "Check the details and try again.", {
      fieldErrors: inputFieldErrors(parsed.error),
      hint: "Fix the fields it names and call it again with every required field.",
    });
  }

  if (capability.authorize === undefined) return preparedCall(parsed.data, undefined);

  const row = await capability.authorize(
    narrowedContext(capability.ports, context) as PortContext<Ports>,
    parsed.data,
  );

  if (row === null) return refusal("not-found", "That item could not be found.");

  return preparedCall(parsed.data, row);
}
