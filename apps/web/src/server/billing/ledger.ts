import type { BillingLedger } from "@v2/capabilities";

import { billingStore } from "./store";

export function billingLedger(): BillingLedger {
  const store = billingStore();

  return {
    claimEvent: (input) => store.claimEvent(input),
    releaseEvent: (input) => store.releaseEvent(input),
    resolveOwner: (input) => store.resolveOwner(input),
    saveSubscription: (input) => store.saveSubscription(input),
    endSubscription: (input) => store.endSubscription(input),
    grantEntitlement: (input) => store.grantEntitlement(input),
    recordInvoice: (input) => store.recordInvoice(input),
    recordPaymentFailure: (input) => store.recordPaymentFailure(input),
    clearPaymentFailure: (owner) => store.clearPaymentFailure(owner),
  };
}
