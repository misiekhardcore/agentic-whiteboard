import { planInEffect } from "../billing/access";
import { defaultPlan } from "../billing/plans";
import type { Plan, PlanAudience } from "../billing/plans";
import type { CapabilityContext } from "../context";

export type WorkspacePlan = {
  plan: Plan;
  audience: PlanAudience;
  available: boolean;
};

export async function workspacePlanFor(
  context: CapabilityContext,
  input: { memberId: string },
): Promise<WorkspacePlan> {
  if (context.billing === undefined) {
    return { plan: defaultPlan(), audience: "person", available: false };
  }

  const billing = await context.billing.context({ memberId: input.memberId });
  if (billing === null) {
    return { plan: defaultPlan(), audience: "person", available: false };
  }

  const records = await context.billing.records({
    owner: billing.owner,
    memberId: billing.memberId,
  });

  return {
    plan: planInEffect(records.entitlement),
    audience: billing.owner.ownerType,
    available: true,
  };
}
