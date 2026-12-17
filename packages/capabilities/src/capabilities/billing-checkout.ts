import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planById, PLAN_IDS } from "../billing/plans";
import { resolveSeats } from "../billing/seats";
import { customerOf, subscriptionIsLive } from "../billing/subscription";
import type { BillingContext } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { organizationRefusal } from "../organization-error";
import { refusal, success } from "../result";

export const billingCheckout = defineCapability<
  { planId: (typeof PLAN_IDS)[number]; seats?: number },
  { clientSecret: string },
  BillingContext | typeof AGENT_CALL
>({
  name: "billing.checkout",
  description: "Start an embedded checkout for a paid plan and the organization seat count.",
  input: z.object({
    planId: z.enum(PLAN_IDS),
    seats: z.number().int().positive().max(10_000).optional(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  run: async (context, input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing.checkout"]);

    const resource = {
      ownerType: billing.owner.ownerType,
      ownerId: billing.owner.ownerId,
      role: billing.role,
    };

    if (!can(context.actor, "billing.manage", resource)) {
      return refusal("forbidden", "Only an owner or admin can change the plan.");
    }

    const plan = planById(input.planId);
    if (plan === null || plan.priceMonthlyCents === 0) {
      return refusal("invalid-input", "That plan cannot be bought.", {
        fieldErrors: { planId: "Choose a paid plan." },
      });
    }

    if (!plan.audiences.includes(billing.owner.ownerType)) {
      return refusal("invalid-input", `${plan.name} is not available for this organization.`, {
        fieldErrors: { planId: `${plan.name} is not available for this organization.` },
      });
    }

    const records = await context.billing.records({
      owner: billing.owner,
      memberId: billing.memberId,
    });
    if (subscriptionIsLive(records.subscription)) {
      return refusal(
        "conflict",
        "This organization already has a subscription. Use Manage to change it.",
      );
    }

    const seats = resolveSeats({
      activeMembers: billing.activeMembers,
      requested: input.seats,
    });
    if (!seats.ok) {
      return refusal("forbidden", seats.error, { fieldErrors: { seats: seats.error } });
    }

    try {
      const { clientSecret } = await context.billing.checkout({
        owner: billing.owner,
        plan,
        seats: seats.seats,
        customerId: customerOf(records.subscription),
      });
      return success({ clientSecret });
    } catch (error) {
      return organizationRefusal(error);
    }
  },
});
