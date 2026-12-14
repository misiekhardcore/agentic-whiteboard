import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { creditsInEffect, planInEffect, seatsInEffect } from "../billing/access";
import { upgradePath } from "../billing/credits";
import { planDifference, plansFor } from "../billing/plans";
import type { BillingAccount, BillingView } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export const billingRead = defineCapability<
  Record<string, never>,
  { view: BillingView },
  BillingAccount | typeof AGENT_CALL
>({
  name: "billing.read",
  description: "Read the account plan, seats, period end, credits and invoices.",
  ports: ["billing", "workspaces"],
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
    if (account === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["billing.read"]);

    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this account's billing.");
    }

    const records = await context.billing.records({
      owner: account.owner,
      memberId: account.memberId,
    });
    const canManage = can(context.actor, "billing.manage", resource);
    const plan = planInEffect(records.entitlement);
    const used = await context.workspaces.countActive(account.owner.ownerId);
    const plans = plansFor(account.owner.ownerType).map((candidate) => ({
      plan: candidate,
      current: candidate.id === plan.id,
      difference: planDifference(plan, candidate),
    }));

    return success({
      view: {
        account: {
          ownerType: account.owner.ownerType,
          ownerId: account.owner.ownerId,
          name: account.name,
          personal: account.personal,
        },
        role: account.role,
        canManage,
        plan,
        seats: seatsInEffect(account, records.entitlement),
        workspaces: { used, limit: plan.maxWorkspaces },
        periodEnd: records.entitlement?.periodEnd ?? null,
        credits: creditsInEffect(plan, records.credits),
        upgrade: canManage ? upgradePath(plan, account.owner.ownerType) : null,
        subscription:
          records.subscription === null
            ? null
            : {
                status: records.subscription.status,
                cancelAtPeriodEnd: records.subscription.cancelAtPeriodEnd,
                currentPeriodEnd: records.subscription.currentPeriodEnd,
              },
        paymentFailure: records.paymentFailure,
        plans,
        invoices: records.invoices,
      },
    });
  },
});
