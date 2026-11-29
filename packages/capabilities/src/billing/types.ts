import type { Role } from "@v2/contracts";

import type { Plan, PlanDifference, PlanId } from "./plans";

/** Which kind of payer an entitlement belongs to. A person and each organization are separate owners. */
export type OwnerType = "person" | "organization";

/** The key of one billing owner. It is never an organization id alone. */
export type BillingOwner = {
  ownerType: OwnerType;
  ownerId: string;
};

export type SubscriptionStatus =
  "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "unpaid";

/** Our mirror of the provider's subscription. One row per billing owner. */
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

/** What an owner may use right now. Only a verified webhook writes this row. */
export type Entitlement = {
  planId: PlanId;
  seats: number;
  periodStart: string;
  periodEnd: string;
  credits: { included: number; used: number };
};

/** A failed charge, as the banner states it. Cleared when a payment succeeds. */
export type PaymentFailure = {
  amountCents: number;
  currency: string;
  failedAt: string;
};

/** One billed period, with the provider's hosted copy of it. */
export type Invoice = {
  id: string;
  periodStart: string;
  periodEnd: string;
  amountCents: number;
  currency: string;
  status: string;
  hostedUrl: string;
};

/** The active account as a billing owner, loaded by a capability's authorize step. */
export type BillingAccount = {
  owner: BillingOwner;
  name: string;
  personal: boolean;
  role: Role | null;
  /** Every active member; a personal account counts one. */
  activeMembers: number;
};

/** The billing rows a view composes. A brand-new owner may have none but the free entitlement. */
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
  /** The provider's customer, when this owner already has one. */
  customerId: string | null;
};

export type PortalRequest = {
  owner: BillingOwner;
  customerId: string;
};

/**
 * The billing port the app implements over Postgres and the provider. The
 * kernel holds no provider client and no database connection, so the rules are
 * testable with this port and nothing else.
 */
export type BillingGateway = {
  /** The active account as a billing owner, or `null` when the person does not belong to it. */
  account(input: { userId: string; accountId: string }): Promise<BillingAccount | null>;
  records(owner: BillingOwner): Promise<BillingRecords>;
  /** Opens the provider's hosted checkout for one plan and returns its address. */
  checkout(input: CheckoutRequest): Promise<{ url: string }>;
  /** Opens the provider's portal, where the card and the cancellation live. */
  portal(input: PortalRequest): Promise<{ url: string }>;
};

export type BillingPlanCard = {
  plan: Plan;
  current: boolean;
  difference: PlanDifference;
};

/** The Billing section's whole read. */
export type BillingView = {
  account: { ownerType: OwnerType; ownerId: string; name: string; personal: boolean };
  role: Role | null;
  /** Whether this actor may change the plan; a member reads the same view without the controls. */
  canManage: boolean;
  plan: Plan;
  /** The seats the plan is bought for, or the people the free plan covers. */
  seats: number;
  periodEnd: string | null;
  credits: { included: number; used: number };
  subscription: {
    status: SubscriptionStatus;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string;
  } | null;
  paymentFailure: PaymentFailure | null;
  plans: BillingPlanCard[];
  invoices: Invoice[];
};
