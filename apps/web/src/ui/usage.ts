import type { BillingView } from "@v2/capabilities";

export type ShellUsage = {
  planName: string;
  used: number;
  included: number;
};

export function shellUsage(view: BillingView | null): ShellUsage | null {
  if (view === null) return null;

  return {
    planName: view.plan.name,
    used: view.credits.used,
    included: view.credits.limit,
  };
}
