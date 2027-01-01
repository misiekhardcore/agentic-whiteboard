import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { isPlanToolPart, planOfMessage } from "./planOfMessage";

const first = {
  title: "First plan",
  steps: [{ title: "Read", status: "done" as const }],
};

const newest = {
  title: "Newest plan",
  steps: [
    { title: "Read", status: "done" as const },
    { title: "Write", status: "running" as const },
  ],
};

function assistant(parts: UIMessage["parts"]): UIMessage {
  return { id: "assistant-1", role: "assistant", parts };
}

function historyPlanPart(plan: unknown, toolCallId: string): UIMessage["parts"][number] {
  return {
    type: "tool-update_plan",
    toolCallId,
    state: "output-available",
    input: plan,
    output: { ok: true, plan },
  };
}

function streamingPlanPart(plan: unknown, toolCallId: string): UIMessage["parts"][number] {
  return {
    type: "dynamic-tool",
    toolName: "update_plan",
    toolCallId,
    state: "input-available",
    input: plan,
  };
}

describe("the plan of a chat message", () => {
  it("returns the newest plan when several update_plan calls arrive for one message", () => {
    const message = assistant([
      historyPlanPart(first, "plan-1"),
      { type: "text", text: "Working." },
      historyPlanPart(newest, "plan-2"),
    ]);

    expect(planOfMessage(message)).toEqual(newest);
  });

  it("reads the plan from a streamed dynamic tool part", () => {
    expect(planOfMessage(assistant([streamingPlanPart(newest, "plan-1")]))).toEqual(newest);
  });

  it("returns null when the message has no valid update_plan call", () => {
    expect(planOfMessage(assistant([{ type: "text", text: "Hello" }]))).toBeNull();
    expect(
      planOfMessage(
        assistant([
          historyPlanPart({ title: "Bad", steps: [] }, "plan-1"),
          streamingPlanPart(
            {
              title: "Two running",
              steps: [
                { title: "One", status: "running" },
                { title: "Two", status: "running" },
              ],
            },
            "plan-2",
          ),
        ]),
      ),
    ).toBeNull();
  });

  it("recognises plan tool parts in both the history and stream forms", () => {
    expect(isPlanToolPart(historyPlanPart(newest, "plan-1"))).toBe(true);
    expect(isPlanToolPart(streamingPlanPart(newest, "plan-1"))).toBe(true);
    expect(isPlanToolPart({ type: "tool-doc_read", toolCallId: "call-1" })).toBe(false);
    expect(isPlanToolPart({ type: "text" })).toBe(false);
  });
});
