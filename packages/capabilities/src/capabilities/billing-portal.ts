import { z } from "zod";

import { accountRefusal } from "../account-error";
import { customerOf } from "../billing/subscription";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

/**
 * The provider's portal is where the card, the invoices and the cancellation
 * live. Opening it changes nothing here: the plan and the period move only when
 * the provider's webhook says they did. A cancellation therefore keeps access
 * until the period end, and the billing page shows that date.
 */
export const billingPortal = defineCapability<
  Record<string, never>,
  { url: string },
  BillingAccount
>({
  name: "billing.portal",
  description: "Open the provider's billing portal for the active account's subscription.",
  effect: "write",
  callers: ["human"],
  tool: {
    kind: "not-a-tool",
    reason: "Managing a subscription is a person's own act; the agent never opens the portal.",
  },
  input: z.object({}),
  output: z.object({ url: z.string().url() }),
  authorize: async (context) => {
    if (context.actor.type !== "user") return null;

    return context.billing.account({
      userId: context.actor.userId,
      accountId: context.actor.accountId,
    });
  },
  run: async (context, _input, account) => {
    if (
      !can(context.actor, "billing.manage", {
        ownerType: account.owner.ownerType,
        ownerId: account.owner.ownerId,
        role: account.role,
      })
    ) {
      return refusal("forbidden", "Only an owner or admin can manage the plan.");
    }

    const records = await context.billing.records(account.owner);
    const customerId = customerOf(records.subscription);
    if (customerId === null) {
      return refusal(
        "conflict",
        "There is no billing account to manage yet. Start with an upgrade.",
      );
    }

    try {
      const { url } = await context.billing.portal({ owner: account.owner, customerId });
      return success({ url });
    } catch (error) {
      return accountRefusal(error);
    }
  },
});
