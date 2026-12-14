import { changesByTopic } from "@v2/contracts";
import type { AuditOutcome, Capability, Result } from "@v2/contracts";

import { auditChangeOf, createdWorkspaceIdOf, surfaceTargetOf, workspaceIdOf } from "./audit";
import type { CapabilityContext } from "./context";
import { inputFieldErrors } from "./internals";
import { refusal } from "./result";

type CallAudit = {
  outcome: AuditOutcome;
  startedAt: number;
  raw: unknown;
  workspaceId: string | null;
  targetSurfaceId: string | null;
};

async function recordCall<Input, Output extends object, Resource>(
  capability: Capability<CapabilityContext, Input, Output, Resource>,
  context: CapabilityContext,
  audit: CallAudit,
): Promise<void> {
  if (context.audit === undefined) return;

  const surface = capability.surface ?? "WORKSPACE";

  try {
    await context.audit.record(
      auditChangeOf({
        name: capability.name,
        surface,
        actor: context.actor,
        accountId: context.actor.accountId,
        workspaceId: audit.workspaceId,
        targetSurfaceId: audit.targetSurfaceId,
        outcome: audit.outcome,
        durationMs: Math.max(0, Date.now() - audit.startedAt),
        approvedByUserId: context.approvedByUserId ?? null,
        proposalId: context.proposalId ?? null,
        raw: audit.raw,
      }),
    );
  } catch (error) {
    void error;
  }
}

export async function invoke<Input, Output extends object, Resource>(
  capability: Capability<CapabilityContext, Input, Output, Resource>,
  context: CapabilityContext,
  raw: unknown,
): Promise<Result<Output>> {
  const startedAt = Date.now();
  const parsed = capability.input.safeParse(raw);

  if (!parsed.success) {
    await recordCall(capability, context, {
      outcome: "INVALID_INPUT",
      startedAt,
      raw,
      workspaceId: workspaceIdOf(raw),
      targetSurfaceId: null,
    });

    return refusal("invalid-input", "Check the details and try again.", {
      fieldErrors: inputFieldErrors(parsed.error),
      hint: "Fix the fields it names and call it again with every required field.",
    });
  }

  let authorized: Resource | null;
  try {
    authorized =
      capability.authorize === undefined
        ? (undefined as Resource)
        : await capability.authorize(context, parsed.data);
  } catch (error) {
    await recordCall(capability, context, {
      outcome: "FAILED",
      startedAt,
      raw: parsed.data,
      workspaceId: workspaceIdOf(parsed.data),
      targetSurfaceId: null,
    });
    throw error;
  }

  if (authorized === null) {
    await recordCall(capability, context, {
      outcome: "NOT_FOUND",
      startedAt,
      raw: parsed.data,
      workspaceId: workspaceIdOf(parsed.data),
      targetSurfaceId: null,
    });

    return refusal("not-found", "That item could not be found.");
  }

  const resource = authorized as Resource;

  let output: Result<Output>;
  try {
    output = await capability.run(context, parsed.data, resource);
  } catch (error) {
    await recordCall(capability, context, {
      outcome: "FAILED",
      startedAt,
      raw: parsed.data,
      workspaceId: workspaceIdOf(parsed.data),
      targetSurfaceId: null,
    });
    throw error;
  }

  if (!output.ok) {
    await recordCall(capability, context, {
      outcome: "REFUSED",
      startedAt,
      raw: parsed.data,
      workspaceId: workspaceIdOf(parsed.data),
      targetSurfaceId: null,
    });
    return output;
  }

  const result = { ...output };

  if (capability.changes !== undefined) {
    const batches = changesByTopic(capability.changes(result), context.actor);
    if (batches.length > 0 && context.publishChanges !== undefined) {
      try {
        context.publishChanges(batches);
      } catch (error) {
        console.error("[changes] a publisher rejected a committed write's change keys", error);
      }
    }
  }

  if (capability.ownerRecordsChange !== true) {
    const surface = capability.surface ?? "WORKSPACE";
    const workspaceId =
      workspaceIdOf(parsed.data) ?? workspaceIdOf(result) ?? createdWorkspaceIdOf(result);

    await recordCall(capability, context, {
      outcome: "SUCCEEDED",
      startedAt,
      raw: parsed.data,
      workspaceId,
      targetSurfaceId: surfaceTargetOf(surface, workspaceId, resource),
    });
  }

  return result;
}
