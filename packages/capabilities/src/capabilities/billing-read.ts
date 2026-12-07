import { z } from "zod";

import { creditsInEffect, planInEffect, seatsInEffect } from "../billing/access";
import { PLAN_IDS, planDifference, plansFor } from "../billing/plans";
import type { BillingAccount, BillingView } from "../billing/types";
import { can } from "../can";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

const planSchema = z.object({
  id: z.enum(PLAN_IDS),
  name: z.string(),
  audiences: z.array(z.enum(["person", "organization"])),
  priceMonthlyCents: z.number().int().nonnegative(),
  currency: z.literal("usd"),
  creditsPerMonth: z.number().int().nonnegative(),
  seatsIncluded: z.number().int().positive(),
  perSeat: z.boolean(),
  features: z.array(z.string()),
  providerPriceEnv: z.string().nullable(),
});

const invoiceSchema = z.object({
  id: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
  status: z.string(),
  hostedUrl: z.string(),
});

const viewSchema = z.object({
  account: z.object({
    ownerType: z.enum(["person", "organization"]),
    ownerId: z.string(),
    name: z.string(),
    personal: z.boolean(),
  }),
  role: z.enum(["owner", "admin", "member"]).nullable(),
  canManage: z.boolean(),
  plan: planSchema,
  seats: z.number().int().positive(),
  periodEnd: z.string().nullable(),
  credits: z.object({ included: z.number().int(), used: z.number().int() }),
  subscription: z
    .object({
      status: z.enum(["active", "trialing", "past_due", "canceled", "incomplete", "unpaid"]),
      cancelAtPeriodEnd: z.boolean(),
      currentPeriodEnd: z.string(),
    })
    .nullable(),
  paymentFailure: z
    .object({ amountCents: z.number().int(), currency: z.string(), failedAt: z.string() })
    .nullable(),
  plans: z.array(
    z.object({
      plan: planSchema,
      current: z.boolean(),
      difference: z.object({
        creditsPerMonth: z.number().int(),
        priceMonthlyCents: z.number().int(),
      }),
    }),
  ),
  invoices: z.array(invoiceSchema),
});

/**
 * The Billing section for the active account. Any member may read it, because
 * a person needs to know what their account may use; only an owner or admin is
 * offered the controls, and `billing.manage` refuses a direct call.
 *
 * The plan here is the one in effect, not the last one written: an ended period
 * reads as the free plan, so the view and the entitlement rules cannot disagree.
 */
export const billingRead = defineCapability<
  Record<string, never>,
  { view: BillingView },
  BillingAccount
>({
  name: "billing.read",
  description:
    "Read the active account's plan, seats, period end, credits, invoices and available plans.",
  effect: "read",
  callers: ["human"],
  guidance: {
    family: "billing",
    route: "/dashboard/billing",
    action: "Open Billing",
    steps: [
      {
        page: "Settings → Billing",
        control: "the plan summary",
        outcome: "shows the plan, its seats, the period end and the credits left this period.",
      },
      {
        page: "Settings → Billing",
        control: "View invoices",
        outcome: "lists every invoice the provider has issued for the account.",
      },
    ],
  },
  input: z.object({}),
  output: z.object({ view: viewSchema }),
  authorize: async (context) => {
    const person = personOf(context.actor);

    return context.billing.account({
      userId: person.userId,
      accountId: person.accountId,
    });
  },
  run: async (context, _input, account) => {
    const resource = {
      ownerType: account.owner.ownerType,
      ownerId: account.owner.ownerId,
      role: account.role,
    };

    if (!can(context.actor, "billing.read", resource)) {
      return refusal("forbidden", "You do not have access to this account's billing.");
    }

    const records = await context.billing.records(account.owner);
    const plan = planInEffect(records.entitlement);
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
        canManage: can(context.actor, "billing.manage", resource),
        plan,
        seats: seatsInEffect(account, records.entitlement),
        periodEnd: records.entitlement?.periodEnd ?? null,
        credits: creditsInEffect(plan, records.entitlement),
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
