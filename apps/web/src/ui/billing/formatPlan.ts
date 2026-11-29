import type { Plan, PlanDifference } from "@v2/capabilities";

/**
 * The one place a plan's money, credits and dates become text. The billing page
 * and the payment banner import these instead of restating a number, so the
 * catalog stays the only definition of what a plan costs and grants.
 */
export function formatMoney(cents: number, currency = "usd"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function formatPrice(plan: Plan): string {
  if (plan.priceMonthlyCents === 0) return "Free";

  const price = formatMoney(plan.priceMonthlyCents, plan.currency);
  return plan.perSeat ? `${price} / seat / month` : `${price} / month`;
}

export function formatCredits(credits: number): string {
  return `${new Intl.NumberFormat("en-US").format(credits)} credits`;
}

export function formatCreditsPerMonth(credits: number): string {
  return `${formatCredits(credits)} each month`;
}

export function describeDifference(difference: PlanDifference): string {
  const parts: string[] = [];

  if (difference.creditsPerMonth !== 0) {
    const sign = difference.creditsPerMonth > 0 ? "+" : "−";
    parts.push(`${sign}${formatCredits(Math.abs(difference.creditsPerMonth))}`);
  }

  if (difference.priceMonthlyCents !== 0) {
    const sign = difference.priceMonthlyCents > 0 ? "+" : "−";
    parts.push(`${sign}${formatMoney(Math.abs(difference.priceMonthlyCents))} / month`);
  }

  return parts.length === 0 ? "Same price and allowance" : parts.join(" · ");
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
