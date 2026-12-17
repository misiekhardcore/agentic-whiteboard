import type { Refusal } from "@v2/contracts";

import { planInEffect } from "../billing/access";
import { upgradePath } from "../billing/credits";
import { defaultPlan } from "../billing/plans";
import type { Plan, PlanAudience } from "../billing/plans";
import type { CapabilityContext } from "../context";
import { refusal } from "../result";

export type WorkspaceLimit = {
  limit: number | null;
  plan: Plan;
  audience: PlanAudience;
};

export async function workspaceLimitFor(
  context: CapabilityContext,
  input: { memberId: string },
): Promise<WorkspaceLimit> {
  if (context.billing === undefined) {
    return { limit: null, plan: defaultPlan(), audience: "person" };
  }

  const billing = await context.billing.context({ memberId: input.memberId });

  if (billing === null) {
    return { limit: null, plan: defaultPlan(), audience: "person" };
  }

  const records = await context.billing.records({
    owner: billing.owner,
    memberId: billing.memberId,
  });
  const plan = planInEffect(records.entitlement);

  return { limit: plan.maxWorkspaces, plan, audience: billing.owner.ownerType };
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
