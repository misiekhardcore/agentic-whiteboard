import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { customerOf } from "../billing/subscription";
import type { BillingContext } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { organizationRefusal } from "../organization-error";
import { refusal, success } from "../result";

export const billingPortal = defineCapability<
  Record<string, unknown>,
  { url: string },
  BillingContext | typeof AGENT_CALL
>({
  name: "billing.portal",
  description: "Open the billing portal for the organization subscription.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  run: async (context, _input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing.portal"]);

    if (
      !can(context.actor, "billing.manage", {
        ownerType: billing.owner.ownerType,
        ownerId: billing.owner.ownerId,
        role: billing.role,
      })
    ) {
      return refusal("forbidden", "Only an owner or admin can manage the plan.");
    }

    const records = await context.billing.records({
      owner: billing.owner,
      memberId: billing.memberId,
    });
    const customerId = customerOf(records.subscription);
    if (customerId === null) {
      return refusal(
        "conflict",
        "There is no organization billing to manage yet. Start with an upgrade.",
      );
    }

    try {
      const { url } = await context.billing.portal({ owner: billing.owner, customerId });
      return success({ url });
    } catch (error) {
      return organizationRefusal(error);
    }
  },
});
