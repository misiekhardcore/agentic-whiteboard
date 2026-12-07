import { changesByTopic } from "@v2/contracts";
import type { Capability, Result } from "@v2/contracts";

import type { CapabilityContext } from "./context";
import { inputFieldErrors } from "./internals";
import { refusal } from "./result";
import { agentAnswerFor } from "./treatment";

/**
 * The one way a capability is called. Every caller goes through it, so the
 * caller check, validation, authorization and result contract cannot be
 * skipped by a new entry point.
 *
 * Only a broken handler throws (its output does not match the declared schema);
 * everything a caller can cause is returned as a value.
 */
export async function invoke<Input, Output extends object, Resource>(
  capability: Capability<CapabilityContext, Input, Output, Resource>,
  context: CapabilityContext,
  raw: unknown,
): Promise<Result<Output>> {
  if (context.actor.type === "agent") {
    // An agent that reached an account-owned capability is answered with the
    // record the capability holds: hiding the tool is not the protection, and a
    // parked approval is not a substitute for the authority the agent does not
    // have. A person's own call performs the operation.
    const answer = agentAnswerFor(capability);
    if (answer !== null) {
      return refusal("forbidden", "That operation is not available here.", {
        hint: answer,
      });
    }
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

  // The payload is parsed, not cast: a handler returning the wrong shape is a
  // bug and must fail loudly instead of handing a caller a malformed result.
  const result = { ok: true as const, ...capability.output.parse(output) };

  // A refusal returned above publishes nothing, and a read declares nothing:
  // only a committed write names the datasets it changed. Publication is
  // scheduled after the handler and never awaited, so a slow gateway can delay
  // a result but cannot fail it.
  if (capability.effect === "write" && capability.changes !== undefined) {
    const batches = changesByTopic(capability.changes(result), context.actor);
    if (batches.length > 0 && context.publishChanges !== undefined) {
      try {
        context.publishChanges(batches);
      } catch {
        // The publisher logs its own failure; a committed write is not one.
      }
    }
  }

  return result;
}
