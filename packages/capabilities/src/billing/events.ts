import type { PlanId } from "./plans";
import type {
  BillingOwner,
  Invoice,
  PaymentFailure,
  Subscription,
  SubscriptionStatus,
} from "./types";

/**
 * What a provider event means once the adapter has translated it. Nothing
 * provider-specific reaches the rules: the adapter verifies the signature, maps
 * a price id to a plan, and hands the kernel one of these.
 */
type BillingEventCommon = {
  /** The provider's event id. Idempotency is the whole reason it travels along. */
  id: string;
  providerType: string;
  /** The payer the event names, when the provider's metadata carried it. */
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

/**
 * The writes a provider event needs, implemented over Postgres. Claiming an
 * event id is the idempotency gate: a replayed delivery is refused before any
 * period or credit is written.
 */
export type BillingLedger = {
  claimEvent(input: { id: string; type: string }): Promise<boolean>;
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
