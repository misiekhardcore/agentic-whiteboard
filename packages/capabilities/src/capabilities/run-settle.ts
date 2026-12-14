import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { creditsForTokens } from "../billing/credits";
import type { BillingAccount } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runSettle = defineCapability<
  { runId: string; inputTokens: number; outputTokens: number },
  { charged: number },
  BillingAccount | typeof AGENT_CALL
>({
  name: "run.settle",
  description: "Settle a finished run's reservation and charge the tokens it used.",
  ports: ["billing"],
  input: z.object({
    runId: z.string().min(1),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  changes: () => [{ key: CHANGE_KEYS.credits, scope: "person" }],
  run: async (context, input, account) => {
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run.settle"]);

    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this account's credits.");
    }

    const charged = creditsForTokens(input.inputTokens + input.outputTokens);

    await context.billing.settleRun({
      runId: input.runId,
      credits: charged,
    });

    return success({ charged });
  },
});
