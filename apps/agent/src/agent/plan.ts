import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { isPlan, PLAN_STEP_STATUSES, PLAN_TOOL_NAME } from "@v2/contracts";
import type { Plan, Result } from "@v2/contracts";
import { z } from "zod";

import type { ToolResult } from "./tools";

export const UPDATE_PLAN_DESCRIPTION =
  "Set or replace the plan for this request. Call it to make a plan, and again whenever the plan changes or a step changes status.";

const UPDATE_PLAN_INSTRUCTIONS = [
  "For a request that needs more than one step, call update_plan first with a short title and the ordered steps.",
  "Keep the plan current as you work: mark one step running when you start it and done when it is complete.",
  "Skip update_plan for a request you can answer in one step.",
  "The plan is shown to the person as a dedicated component, so do not repeat the plan or its steps as text.",
].join(" ");

const PlanInput = z.object({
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

const INVALID_PLAN =
  "update_plan needs { title, steps: [{ title, status }] } with at least one step, status done, running or pending, and at most one running step.";

export const updatePlanTool = {
  name: PLAN_TOOL_NAME,
  description: UPDATE_PLAN_DESCRIPTION,
  modelSchema: PlanInput,
  instructions: UPDATE_PLAN_INSTRUCTIONS,
  run(args: unknown): ToolResult {
    if (!isPlan(args)) {
      return {
        ok: false,
        output: { ok: false, code: "invalid-input", error: INVALID_PLAN } satisfies Result,
      };
    }

    return { ok: true, output: { ok: true, plan: args } };
  },
};

export function planOfMessages(messages: readonly BaseMessage[]): Plan | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined) continue;
    if (HumanMessage.isInstance(message)) return null;
    if (!AIMessage.isInstance(message)) continue;

    const calls = message.tool_calls ?? [];
    for (let callIndex = calls.length - 1; callIndex >= 0; callIndex -= 1) {
      const call = calls[callIndex];
      if (call !== undefined && call.name === PLAN_TOOL_NAME && isPlan(call.args)) return call.args;
    }
  }

  return null;
}
