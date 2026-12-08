import type { Subscription } from "./types";

export function subscriptionIsLive(subscription: Subscription | null): boolean {
  return subscription !== null && subscription.status !== "canceled";
}

export function customerOf(subscription: Subscription | null): string | null {
  return subscription?.providerCustomerId ?? null;
}
