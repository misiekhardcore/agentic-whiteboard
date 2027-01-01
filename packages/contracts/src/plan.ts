import { isOneOf, isRecord } from "./guards";

export const PLAN_TOOL_NAME = "update_plan";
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
  if (!isRecord(value)) return false;
  if (typeof value.title !== "string" || value.title.length === 0) return false;
  if (!Array.isArray(value.steps) || value.steps.length === 0) return false;

  let running = 0;
  for (const step of value.steps as unknown[]) {
    if (!isPlanStep(step)) return false;
    if (step.status === "running") running += 1;
  }

  return running <= 1;
}
