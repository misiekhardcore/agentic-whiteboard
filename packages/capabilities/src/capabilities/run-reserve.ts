import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planInEffect } from "../billing/access";
import { exhaustionMessage, runBudget } from "../billing/credits";
import type { BillingContext } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runReserve = defineCapability<
  { runId: string },
  { creditGrant: number },
  BillingContext | typeof AGENT_CALL
>({
  name: "run.reserve",
  description: "Reserve the credits a run needs before it starts.",
  input: z.object({ runId: z.string().min(1) }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  changes: () => [{ key: CHANGE_KEYS.credits, scope: "person" }],
  run: async (context, input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run.reserve"]);

    const resource = {
      ownerType: billing.owner.ownerType,
      ownerId: billing.owner.ownerId,
      role: billing.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this organization's credits.");
    }

    const records = await context.billing.records({
      owner: billing.owner,
      memberId: billing.memberId,
    });
    const entitlement = records.entitlement;

    if (entitlement === null) {
      return refusal("not-found", "This organization has no plan to charge a run to.");
    }

    const plan = planInEffect(entitlement);
    const budget = runBudget(plan, records.credits, billing.owner.ownerType, entitlement.periodEnd);

    if (!budget.allowed) return refusal("forbidden", exhaustionMessage(budget));

    const reserved = await context.billing.reserveCredits({
      memberId: billing.memberId,
      payer: billing.owner,
      period: { start: entitlement.periodStart, end: entitlement.periodEnd },
      runId: input.runId,
      credits: budget.grant,
      limit: budget.limit,
    });

    if (reserved.state === "refused") {
      return refusal("forbidden", exhaustionMessage({ ...budget, allowed: false, remaining: 0 }));
    }

    return success({ creditGrant: budget.grant });
  },
});
