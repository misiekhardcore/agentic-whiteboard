import type { BillingLedger } from "@v2/capabilities";

import { billingStore } from "./store";

/**
 * The writes a verified provider event needs. The store answers rows; the rules
 * in `@v2/capabilities` decide which writes an event produces.
 */
export function billingLedger(): BillingLedger {
  const store = billingStore();

  return {
    claimEvent: (input) => store.claimEvent(input),
    resolveOwner: (input) => store.resolveOwner(input),
    saveSubscription: (input) => store.saveSubscription(input),
    endSubscription: (input) => store.endSubscription(input),
    grantEntitlement: (input) => store.grantEntitlement(input),
    recordInvoice: (input) => store.recordInvoice(input),
    recordPaymentFailure: (input) => store.recordPaymentFailure(input),
    clearPaymentFailure: (owner) => store.clearPaymentFailure(owner),
  };
}
