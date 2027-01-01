import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { creditsInEffect, planInEffect, seatsInEffect } from "../billing/access";
import { upgradePath } from "../billing/credits";
import { planDifference, plansFor } from "../billing/plans";
import type { BillingContext, BillingView } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const billingRead = defineCapability<
  Record<string, unknown>,
  { view: BillingView },
  BillingContext | typeof AGENT_CALL
>({
  name: "billing_read",
  description: "Read the organization plan, seats, period end, credits and invoices.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  run: async (context, _input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing_read"]);

    const resource = {
      ownerType: billing.owner.ownerType,
      ownerId: billing.owner.ownerId,
      role: billing.role,
    };

    if (!can(context.actor, "billing_read", resource)) {
      return refusal("forbidden", "You do not have access to this organization's billing.");
    }

    const records = await context.billing.records({
      owner: billing.owner,
      memberId: billing.memberId,
    });
    const canManage = can(context.actor, "billing_manage", resource);
    const plan = planInEffect(records.entitlement);
    const used = await context.workspaces.countActive(billing.owner.ownerId);
    const plans = plansFor(billing.owner.ownerType).map((candidate) => ({
      plan: candidate,
      current: candidate.id === plan.id,
      difference: planDifference(plan, candidate),
    }));

    return success({
      view: {
        organization: {
          id: billing.organization.id,
          name: billing.organization.name,
          personal: billing.organization.personal,
          ownerType: billing.owner.ownerType,
          ownerId: billing.owner.ownerId,
        },
        role: billing.role,
        canManage,
        plan,
        seats: seatsInEffect(billing, records.entitlement),
        workspaces: { used, limit: plan.maxWorkspaces },
        periodEnd: records.entitlement?.periodEnd ?? null,
        credits: creditsInEffect(plan, records.credits),
        upgrade: canManage ? upgradePath(plan, billing.owner.ownerType) : null,
        subscription:
          records.subscription === null
            ? null
            : {
                status: records.subscription.status,
                cancelAtPeriodEnd: records.subscription.cancelAtPeriodEnd,
                currentPeriodEnd: records.subscription.currentPeriodEnd,
              },
        paymentFailure: records.paymentFailure,
        plans,
        invoices: records.invoices,
      },
    });
  },
});
