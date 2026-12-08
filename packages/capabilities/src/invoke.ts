import { callerOf, changesByTopic } from "@v2/contracts";
import type { Capability, Result } from "@v2/contracts";

import type { CapabilityContext } from "./context";
import { inputFieldErrors } from "./internals";
import { refusal } from "./result";

export async function invoke<Input, Output extends object, Resource>(
  capability: Capability<CapabilityContext, Input, Output, Resource>,
  context: CapabilityContext,
  raw: unknown,
): Promise<Result<Output>> {
  if (!capability.callers.includes(callerOf(context.actor))) {
    return refusal("not-a-caller", "That operation is not available here.");
  }

  const parsed = capability.input.safeParse(raw);
  if (!parsed.success) {
    return refusal("invalid-input", "Check the details and try again.", {
      fieldErrors: inputFieldErrors(parsed.error),
      hint: "Fix the fields it names and call it again with every required field.",
    });
  }

  const resource =
    capability.authorize === undefined
      ? (undefined as Resource)
      : await capability.authorize(context, parsed.data);

  if (resource === null) {
    return refusal("not-found", "That item could not be found.");
  }

  const output = await capability.run(context, parsed.data, resource);
  if (!output.ok) return output;

  const result = { ok: true as const, ...capability.output.parse(output) };

  if (capability.effect === "write" && capability.changes !== undefined) {
    const batches = changesByTopic(capability.changes(result), context.actor);
    if (batches.length > 0 && context.publishChanges !== undefined) {
      try {
        context.publishChanges(batches);
      } catch (error) {
        void error;
      }
    }
  }

  return result;
}
