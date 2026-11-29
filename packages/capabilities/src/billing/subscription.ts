import type { Subscription } from "./types";

/**
 * A subscription is live until the provider says it ended. A cancellation that
 * is scheduled for the period end is still live, because the access it paid for
 * has not run out yet.
 */
export function subscriptionIsLive(subscription: Subscription | null): boolean {
  return subscription !== null && subscription.status !== "canceled";
}

/** The provider's customer for this owner, when a subscription ever recorded one. */
export function customerOf(subscription: Subscription | null): string | null {
  return subscription?.providerCustomerId ?? null;
}
