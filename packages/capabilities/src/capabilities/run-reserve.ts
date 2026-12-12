import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planInEffect } from "../billing/access";
import { exhaustionMessage, runBudget } from "../billing/credits";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runReserve = defineCapability<
  { runId: string },
  { creditGrant: number },
  BillingAccount | typeof AGENT_CALL
>({
  name: "run.reserve",
  description: "Reserve the credits a run needs before it starts.",
  input: z.object({ runId: z.string().min(1) }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  run: async (context, input, account) => {
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run.reserve"]);

    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this account's credits.");
    }

    const records = await context.billing.records(account.owner);
    const plan = planInEffect(records.entitlement);
    const budget = runBudget(plan, records.entitlement, account.owner.ownerType);

    if (!budget.allowed) return refusal("forbidden", exhaustionMessage(budget));

    const reserved = await context.billing.reserveCredits({
      owner: account.owner,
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
