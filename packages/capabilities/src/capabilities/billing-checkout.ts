import { z } from "zod";

import { accountRefusal } from "../account-error";
import { planById, PLAN_IDS } from "../billing/plans";
import { resolveSeats } from "../billing/seats";
import { customerOf, subscriptionIsLive } from "../billing/subscription";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

/**
 * Buying a plan opens the provider's hosted checkout, with the price the
 * catalog names and the seats the account actually has. Nothing is granted
 * here: the provider's verified webhook is the only writer of an entitlement,
 * so returning from checkout proves nothing.
 *
 * A free plan cannot be bought, a plan from the other audience is refused, and
 * an account that already has a live subscription is sent to Manage rather than
 * starting a second one.
 */
export const billingCheckout = defineCapability<
  { planId: (typeof PLAN_IDS)[number]; seats?: number },
  { url: string },
  BillingAccount
>({
  name: "billing.checkout",
  description: "Open the provider's checkout for a paid plan and the account's seat count.",
  effect: "write",
  callers: ["human"],
  guidance: {
    family: "billing",
    route: "/dashboard/billing",
    action: "Open Billing",
    steps: [
      {
        page: "Settings → Billing",
        control: "Upgrade",
        outcome: "opens the provider's checkout for the plan and the account's seats.",
      },
      {
        page: "Checkout",
        control: "Pay",
        outcome:
          "starts the subscription; the plan changes only when the provider confirms the payment.",
      },
    ],
  },
  input: z.object({
    planId: z.enum(PLAN_IDS),
    seats: z.number().int().positive().max(10_000).optional(),
  }),
  output: z.object({ url: z.string().url() }),
  authorize: async (context) => {
    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  run: async (context, input, account) => {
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

    const records = await context.billing.records(account.owner);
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
      const { url } = await context.billing.checkout({
        owner: account.owner,
        plan,
        seats: seats.seats,
        customerId: customerOf(records.subscription),
      });
      return success({ url });
    } catch (error) {
      return accountRefusal(error);
    }
  },
});
