import type { Role } from "@v2/contracts";

import type { CreditBudget, UpgradePath } from "./credits";
import type { Plan, PlanDifference, PlanId } from "./plans";

export type OwnerType = "person" | "organization";

export type BillingOwner = {
  ownerType: OwnerType;
  ownerId: string;
};

export type SubscriptionStatus =
  "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "unpaid";

export type Subscription = {
  provider: "stripe";
  providerCustomerId: string;
  providerSubscriptionId: string;
  planId: PlanId;
  status: SubscriptionStatus;
  seats: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
};

export type Entitlement = {
  planId: PlanId;
  seats: number;
  periodStart: string;
  periodEnd: string;
  credits: { included: number; used: number };
  reserved?: number;
};

export type PaymentFailure = {
  amountCents: number;
  currency: string;
  failedAt: string;
};

export type Invoice = {
  id: string;
  periodStart: string;
  periodEnd: string;
  amountCents: number;
  currency: string;
  status: string;
  hostedUrl: string;
};

export type BillingAccount = {
  owner: BillingOwner;
  name: string;
  personal: boolean;
  role: Role | null;
  activeMembers: number;
};

export type BillingRecords = {
  entitlement: Entitlement | null;
  subscription: Subscription | null;
  paymentFailure: PaymentFailure | null;
  invoices: Invoice[];
};

export type CheckoutRequest = {
  owner: BillingOwner;
  plan: Plan;
  seats: number;
  customerId: string | null;
};

export type PortalRequest = {
  owner: BillingOwner;
  customerId: string;
};

export type BillingGateway = {
  account(input: { userId: string; accountId: string }): Promise<BillingAccount | null>;
  records(owner: BillingOwner): Promise<BillingRecords>;
  checkout(input: CheckoutRequest): Promise<{ url: string }>;
  portal(input: PortalRequest): Promise<{ url: string }>;
  reserveCredits(input: {
    owner: BillingOwner;
    runId: string;
    credits: number;
    limit: number;
  }): Promise<{ state: "reserved" } | { state: "refused" }>;
  settleRun(input: { owner: BillingOwner; runId: string; credits: number }): Promise<void>;
};

export type BillingPlanCard = {
  plan: Plan;
  current: boolean;
  difference: PlanDifference;
};

export type BillingView = {
  account: { ownerType: OwnerType; ownerId: string; name: string; personal: boolean };
  role: Role | null;
  canManage: boolean;
  plan: Plan;
  seats: number;
  periodEnd: string | null;
  credits: CreditBudget;
  upgrade: UpgradePath | null;
  subscription: {
    status: SubscriptionStatus;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string;
  } | null;
  paymentFailure: PaymentFailure | null;
  plans: BillingPlanCard[];
  invoices: Invoice[];
};
