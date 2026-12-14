import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { planInEffect } from "../billing/access";
import { runBudget } from "../billing/credits";
import type { RunBudget } from "../billing/credits";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runBudgetRead = defineCapability<
  Record<string, never>,
  { budget: RunBudget },
  BillingAccount | typeof AGENT_CALL
>({
  name: "run.budget",
  description: "Read the credits a run may use, and whether one can start now.",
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
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run.budget"]);

    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this account's credits.");
    }

    const records = await context.billing.records({
      owner: account.owner,
      memberId: account.memberId,
    });
    const plan = planInEffect(records.entitlement);

    return success({
      budget: runBudget(
        plan,
        records.credits,
        account.owner.ownerType,
        records.entitlement?.periodEnd ?? null,
      ),
    });
  },
});
