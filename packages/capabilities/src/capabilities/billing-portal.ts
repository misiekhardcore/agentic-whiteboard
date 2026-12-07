import { z } from "zod";

import { accountRefusal } from "../account-error";
import { customerOf } from "../billing/subscription";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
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
  guidance: {
    family: "billing",
    route: "/dashboard/billing",
    action: "Open Billing",
    steps: [
      {
        page: "Settings → Billing",
        control: "Manage card and cancellation",
        outcome: "opens the provider's portal for this account's subscription.",
      },
      {
        page: "Provider portal",
        control: "Cancel plan",
        outcome:
          "ends the subscription at the close of the paid period; access continues until that date.",
      },
    ],
  },
  input: z.object({}),
  output: z.object({ url: z.string().url() }),
  authorize: async (context) => {
    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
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
