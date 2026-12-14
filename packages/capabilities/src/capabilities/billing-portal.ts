import { z } from "zod";

import { accountRefusal } from "../account-error";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { customerOf } from "../billing/subscription";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const billingPortal = defineCapability<
  Record<string, never>,
  { url: string },
  BillingAccount | typeof AGENT_CALL
>({
  name: "billing.portal",
  description: "Open the billing portal for the account subscription.",
  ports: ["billing"],
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  run: async (context, _input, account) => {
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing.portal"]);

    if (
      !can(context.actor, "billing.manage", {
        ownerType: account.owner.ownerType,
        ownerId: account.owner.ownerId,
        role: account.role,
      })
    ) {
      return refusal("forbidden", "Only an owner or admin can manage the plan.");
    }

    const records = await context.billing.records({
      owner: account.owner,
      memberId: account.memberId,
    });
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
