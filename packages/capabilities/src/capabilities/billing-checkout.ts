import { z } from "zod";

import { accountRefusal } from "../account-error";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planById, PLAN_IDS } from "../billing/plans";
import { resolveSeats } from "../billing/seats";
import { customerOf, subscriptionIsLive } from "../billing/subscription";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const billingCheckout = defineCapability<
  { planId: (typeof PLAN_IDS)[number]; seats?: number },
  { clientSecret: string },
  BillingAccount | typeof AGENT_CALL
>({
  name: "billing.checkout",
  description: "Start an embedded checkout for a paid plan and the account seat count.",
  ports: ["billing"],
  input: z.object({
    planId: z.enum(PLAN_IDS),
    seats: z.number().int().positive().max(10_000).optional(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  run: async (context, input, account) => {
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing.checkout"]);

    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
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

    if (!plan.audiences.includes(account.owner.ownerType)) {
      return refusal("invalid-input", `${plan.name} is not available for this account.`, {
        fieldErrors: { planId: `${plan.name} is not available for this account.` },
      });
    }

    const records = await context.billing.records({
      owner: account.owner,
      memberId: account.memberId,
    });
    if (subscriptionIsLive(records.subscription)) {
      return refusal(
        "conflict",
        "This account already has a subscription. Use Manage to change it.",
      );
    }

    const seats = resolveSeats({
      activeMembers: account.activeMembers,
      requested: input.seats,
    });
    if (!seats.ok) {
      return refusal("forbidden", seats.error, { fieldErrors: { seats: seats.error } });
    }

    try {
      const { clientSecret } = await context.billing.checkout({
        owner: account.owner,
        plan,
        seats: seats.seats,
        customerId: customerOf(records.subscription),
      });
      return success({ clientSecret });
    } catch (error) {
      return accountRefusal(error);
    }
  },
});
