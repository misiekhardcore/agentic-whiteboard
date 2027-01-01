import type { Refusal } from "@v2/contracts";

import { upgradePath } from "../billing/credits";
import type { Plan, PlanAudience } from "../billing/plans";
import type { CapabilityContext } from "../context";
import { refusal } from "../result";

import { workspacePlanFor } from "./workspace-plan";

export type WorkspaceLimit = {
  limit: number | null;
  plan: Plan;
  audience: PlanAudience;
};

export async function workspaceLimitFor(
  context: CapabilityContext,
  input: { memberId: string },
): Promise<WorkspaceLimit> {
  const resolved = await workspacePlanFor(context, input);

  return {
    limit: resolved.available ? resolved.plan.maxWorkspaces : null,
    plan: resolved.plan,
    audience: resolved.audience,
  };
}

export function limitReachedRefusal(limit: WorkspaceLimit, count: number): Refusal {
  const upgraded = upgradePath(limit.plan, limit.audience);
  const wayOut =
    upgraded === null
      ? "Archive or delete a workspace to free a slot."
      : `Archive or delete a workspace to free a slot, or upgrade to ${upgraded.name}.`;

  return refusal(
    "limit-reached",
    `This organization has ${count} of ${limit.limit} workspaces on the ${limit.plan.name} plan. ${wayOut}`,
  );
}
