import { DEFAULT_PLAN_ID, PLAN_IDS } from "@v2/capabilities";
import type { BillingGateway, PlanId } from "@v2/capabilities";
import { isRole } from "@v2/contracts";
import type { Role } from "@v2/contracts";
import { createBillingStore } from "@v2/db";

type BillingStore = ReturnType<typeof createBillingStore>;

function roleOf(value: string | null): Role | null {
  if (value === null) return null;
  return isRole(value) ? value : "member";
}

function planIdOf(value: string): PlanId {
  return (PLAN_IDS as readonly string[]).includes(value) ? (value as PlanId) : DEFAULT_PLAN_ID;
}

export function agentBilling(store: BillingStore): BillingGateway {
  return {
    async context({ memberId }) {
      const row = await store.context({ memberId });
      if (row === null) return null;

      return {
        organization: {
          id: row.organizationId,
          name: row.organizationName,
          personal: row.personal,
        },
        owner: { ownerType: row.ownerType, ownerId: row.ownerId },
        role: roleOf(row.role),
        activeMembers: row.activeMembers,
        memberId: row.memberId,
      };
    },

    async records({ owner }) {
      const row = await store.records(owner);

      return {
        entitlement:
          row.entitlement === null
            ? null
            : {
                planId: planIdOf(row.entitlement.planId),
                seats: row.entitlement.seats,
                periodStart: row.entitlement.periodStart.toISOString(),
                periodEnd: row.entitlement.periodEnd.toISOString(),
              },
        credits: { used: 0, reserved: 0 },
        subscription: null,
        paymentFailure: null,
        invoices: [],
      };
    },

    checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
    portal: () => Promise.reject(new Error("billing_portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run_settle was not expected")),
  };
}
