import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planInEffect } from "../billing/access";
import { runBudget } from "../billing/credits";
import type { RunBudget } from "../billing/credits";
import type { BillingContext } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runBudgetRead = defineCapability<
  Record<string, unknown>,
  { budget: RunBudget },
  BillingContext | typeof AGENT_CALL
>({
  name: "run_budget",
  description: "Read the credits a run may use, and whether one can start now.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  run: async (context, _input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run_budget"]);

    const resource = {
      ownerType: billing.owner.ownerType,
      ownerId: billing.owner.ownerId,
      role: billing.role,
    };

    if (!can(context.actor, "billing_read", resource)) {
      return refusal("forbidden", "You do not have access to this organization's credits.");
    }

    const records = await context.billing.records({
      owner: billing.owner,
      memberId: billing.memberId,
    });
    const plan = planInEffect(records.entitlement);

    return success({
      budget: runBudget(
        plan,
        records.credits,
        billing.owner.ownerType,
        records.entitlement?.periodEnd ?? null,
      ),
    });
  },
});
