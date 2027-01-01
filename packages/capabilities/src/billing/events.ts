import type { PlanId } from "./plans";
import type {
  BillingOwner,
  Invoice,
  PaymentFailure,
  Subscription,
  SubscriptionStatus,
} from "./types";

type BillingEventCommon = {
  id: string;
  providerType: string;
  owner: BillingOwner | null;
  providerSubscriptionId: string | null;
  providerCustomerId: string | null;
};

export type SubscriptionChangedEvent = BillingEventCommon & {
  type: "subscription.changed";
  planId: PlanId;
  status: SubscriptionStatus;
  seats: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
};

export type SubscriptionEndedEvent = BillingEventCommon & {
  type: "subscription.ended";
  endedAt: string;
};

export type InvoicePaidEvent = BillingEventCommon & {
  type: "invoice.paid";
  invoice: Invoice;
};

export type InvoiceFailedEvent = BillingEventCommon & {
  type: "invoice.failed";
  amountCents: number;
  currency: string;
  failedAt: string;
};

export type IgnoredBillingEvent = {
  id: string;
  type: "ignored";
  providerType: string;
};

export type BillingEvent =
  | SubscriptionChangedEvent
  | SubscriptionEndedEvent
  | InvoicePaidEvent
  | InvoiceFailedEvent
  | IgnoredBillingEvent;

export type BillingEventResult = {
  applied: boolean;
  reason: "applied" | "duplicate" | "unknown-owner" | "ignored";
};

export type BillingLedger = {
  claimEvent(input: { id: string; type: string }): Promise<boolean>;
  releaseEvent(input: { id: string }): Promise<void>;
  resolveOwner(input: {
    providerSubscriptionId: string | null;
    providerCustomerId: string | null;
  }): Promise<BillingOwner | null>;
  saveSubscription(input: { owner: BillingOwner; subscription: Subscription }): Promise<void>;
  endSubscription(input: {
    owner: BillingOwner;
    providerSubscriptionId: string;
    endedAt: string;
  }): Promise<void>;
  grantEntitlement(input: {
    owner: BillingOwner;
    planId: PlanId;
    seats: number;
    periodStart: string;
    periodEnd: string;
  }): Promise<void>;
  recordInvoice(input: { owner: BillingOwner; invoice: Invoice }): Promise<void>;
  recordPaymentFailure(input: {
    owner: BillingOwner;
    paymentFailure: PaymentFailure;
  }): Promise<void>;
  clearPaymentFailure(owner: BillingOwner): Promise<void>;
};
