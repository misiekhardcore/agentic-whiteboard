import type { Role } from "@v2/contracts";

import type { CreditBudget, CreditUsage, UpgradePath } from "./credits";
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

export type BillingContext = {
  organization: { id: string; name: string; personal: boolean };
  owner: BillingOwner;
  role: Role | null;
  activeMembers: number;
  memberId: string;
};

export type BillingRecords = {
  entitlement: Entitlement | null;
  credits: CreditUsage;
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

export type ReserveCreditsRequest = {
  memberId: string;
  payer: BillingOwner;
  period: { start: string; end: string };
  runId: string;
  credits: number;
  limit: number;
};

export type SettleRunRequest = {
  runId: string;
  credits: number;
};

export type BillingGateway = {
  context(input: { memberId: string }): Promise<BillingContext | null>;
  records(input: { owner: BillingOwner; memberId: string }): Promise<BillingRecords>;
  checkout(input: CheckoutRequest): Promise<{ clientSecret: string }>;
  portal(input: PortalRequest): Promise<{ url: string }>;
  reserveCredits(
    input: ReserveCreditsRequest,
  ): Promise<{ state: "reserved" } | { state: "refused" }>;
  settleRun(input: SettleRunRequest): Promise<void>;
};

export type BillingPlanCard = {
  plan: Plan;
  current: boolean;
  difference: PlanDifference;
};

export type WorkspaceAllowance = {
  used: number;
  limit: number | null;
};

export type BillingView = {
  organization: {
    id: string;
    name: string;
    personal: boolean;
    ownerType: OwnerType;
    ownerId: string;
  };
  role: Role | null;
  canManage: boolean;
  plan: Plan;
  seats: number;
  workspaces: WorkspaceAllowance;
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
