import type { BillingView, UpgradePath } from "@v2/capabilities";

export type ShellUsage = {
  planName: string;
  used: number;
  reserved: number;
  limit: number;
  remaining: number;
  periodEnd: string | null;
  upgrade: UpgradePath | null;
};

export function shellUsage(view: BillingView | null): ShellUsage | null {
  if (view === null) return null;

  return {
    planName: view.plan.name,
    used: view.credits.used,
    reserved: view.credits.reserved,
    limit: view.credits.limit,
    remaining: view.credits.remaining,
    periodEnd: view.periodEnd,
    upgrade: view.upgrade,
  };
}
