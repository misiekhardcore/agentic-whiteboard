import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { creditsForTokens } from "../billing/credits";
import type { BillingContext } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const runSettle = defineCapability<
  { runId: string; inputTokens: number; outputTokens: number },
  { charged: number },
  BillingContext | typeof AGENT_CALL
>({
  name: "run_settle",
  description: "Settle a finished run's reservation and charge the tokens it used.",
  input: z.object({
    runId: z.string().min(1),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    return context.billing.context({ memberId: person.memberId });
  },
  changes: () => [{ key: CHANGE_KEYS.credits, scope: "person" }],
  run: async (context, input, billing) => {
    if (billing === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["run_settle"]);

    const resource = {
      ownerType: billing.owner.ownerType,
      ownerId: billing.owner.ownerId,
      role: billing.role,
    };

    if (!can(context.actor, "billing_read", resource)) {
      return refusal("forbidden", "You do not have access to this organization's credits.");
    }

    const charged = creditsForTokens(input.inputTokens + input.outputTokens);

    await context.billing.settleRun({
      runId: input.runId,
      credits: charged,
    });

    return success({ charged });
  },
});
