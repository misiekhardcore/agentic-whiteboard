import { planById, type Plan } from "@v2/capabilities";

import { routes, signUpPath } from "@/src/routes";

export const PLAN_PARAM = "plan";

export function requestedPlan(value: unknown): Plan | undefined {
  return typeof value === "string" ? (planById(value) ?? undefined) : undefined;
}

export function planDestinationPath(plan: Plan): string {
  return `${routes.dashboardBilling}?${PLAN_PARAM}=${plan.id}`;
}

export function planSignUpPath(plan: Plan): string {
  return plan.priceMonthlyCents > 0 ? signUpPath(planDestinationPath(plan)) : signUpPath();
}
