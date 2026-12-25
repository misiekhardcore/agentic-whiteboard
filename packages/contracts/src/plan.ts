import { isOneOf, isRecord } from "./guards";

export const PLAN_STEP_STATUSES = ["done", "running", "pending"] as const;

export type PlanStepStatus = (typeof PLAN_STEP_STATUSES)[number];

export type PlanStep = {
  title: string;
  status: PlanStepStatus;
};

export type Plan = {
  title: string;
  steps: PlanStep[];
};

function isPlanStep(value: unknown): value is PlanStep {
  return (
    isRecord(value) &&
    typeof value.title === "string" &&
    value.title.length > 0 &&
    isOneOf(value.status, PLAN_STEP_STATUSES)
  );
}

export function isPlan(value: unknown): value is Plan {
  return (
    isRecord(value) &&
    typeof value.title === "string" &&
    value.title.length > 0 &&
    Array.isArray(value.steps) &&
    value.steps.length > 0 &&
    value.steps.every(isPlanStep)
  );
}
