import { z } from "zod";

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

export const UPDATE_PLAN_TOOL = "update_plan";

export const UPDATE_PLAN_DESCRIPTION =
  "Set or replace the plan for this request. Call it to make a plan, and again whenever the plan changes or a step changes status.";

export const UPDATE_PLAN_PROMPT = [
  "For a request that needs more than one step, call update_plan first with a short title and the ordered steps.",
  "Keep the plan current as you work: mark one step running when you start it and done when it is complete.",
  "Skip update_plan for a request you can answer in one step.",
].join(" ");

export const PlanInput = z.object({
  title: z.string().min(1).describe("a short title for the plan"),
  steps: z
    .array(
      z.object({
        title: z.string().min(1).describe("what the step does"),
        status: z.enum(PLAN_STEP_STATUSES).describe("done, running or pending"),
      }),
    )
    .min(1)
    .describe("the ordered steps; at most one is running"),
});

export const updatePlanTool = {
  name: UPDATE_PLAN_TOOL,
  description: UPDATE_PLAN_DESCRIPTION,
  modelSchema: PlanInput,
};

export function parsePlan(args: unknown): { ok: true; plan: Plan } | { ok: false; error: string } {
  const parsed = PlanInput.safeParse(args);

  if (!parsed.success) {
    return {
      ok: false,
      error:
        "update_plan needs { title, steps: [{ title, status }] } with at least one step and status done, running or pending.",
    };
  }

  const running = parsed.data.steps.filter((step) => step.status === "running").length;
  if (running > 1) {
    return { ok: false, error: "update_plan allows at most one running step." };
  }

  return { ok: true, plan: parsed.data };
}
