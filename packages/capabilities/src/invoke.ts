import { changesByTopic } from "@v2/contracts";
import type { AuditOutcome, Refusal, Result } from "@v2/contracts";

import { auditChangeOf, createdWorkspaceIdOf, surfaceTargetOf, workspaceIdOf } from "./audit";
import type { PreparedCall } from "./authorize";
import { authorizeCall, isPreparedCall } from "./authorize";
import type { CapabilityContext } from "./context";
import type { AllPorts, PortContext, PortedCapability } from "./ports";
import { narrowedContext } from "./ports";

type CallAudit = {
  outcome: AuditOutcome;
  startedAt: number;
  raw: unknown;
  workspaceId: string | null;
  targetSurfaceId: string | null;
};

function outcomeOfRefusal(code: string): AuditOutcome {
  if (code === "invalid-input") return "INVALID_INPUT";
  if (code === "not-found") return "NOT_FOUND";
  return "REFUSED";
}

async function recordCall<Input, Output extends object, Resource, Ports extends AllPorts>(
  capability: PortedCapability<Input, Output, Resource, Ports>,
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

export async function invoke<
  Input,
  Output extends object,
  Resource,
  Ports extends AllPorts = AllPorts,
>(
  capability: PortedCapability<Input, Output, Resource, Ports>,
  context: CapabilityContext,
  input: unknown,
): Promise<Result<Output>> {
  const startedAt = Date.now();
  let authorization: PreparedCall | Refusal;

  try {
    authorization = isPreparedCall(input) ? input : await authorizeCall(capability, context, input);
  } catch (error) {
    await recordCall(capability, context, {
      outcome: "FAILED",
      startedAt,
      raw: input,
      workspaceId: workspaceIdOf(input),
      targetSurfaceId: null,
    });
    throw error;
  }

  if (!isPreparedCall(authorization)) {
    await recordCall(capability, context, {
      outcome: outcomeOfRefusal(authorization.code),
      startedAt,
      raw: input,
      workspaceId: workspaceIdOf(input),
      targetSurfaceId: null,
    });

    return authorization;
  }

  const args = authorization.args;
  const resource = authorization.row;

  let output: Result<Output>;
  try {
    output = await capability.run(
      narrowedContext(capability.ports, context) as PortContext<Ports>,
      args as Input,
      resource as Resource,
    );
  } catch (error) {
    await recordCall(capability, context, {
      outcome: "FAILED",
      startedAt,
      raw: args,
      workspaceId: workspaceIdOf(args),
      targetSurfaceId: null,
    });
    throw error;
  }

  if (!output.ok) {
    await recordCall(capability, context, {
      outcome: "REFUSED",
      startedAt,
      raw: args,
      workspaceId: workspaceIdOf(args),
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
      workspaceIdOf(args) ?? workspaceIdOf(result) ?? createdWorkspaceIdOf(result);

    await recordCall(capability, context, {
      outcome: "SUCCEEDED",
      startedAt,
      raw: args,
      workspaceId,
      targetSurfaceId: surfaceTargetOf(surface, workspaceId, resource),
    });
  }

  return result;
}
