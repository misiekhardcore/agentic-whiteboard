import type { BaseMessage } from "@langchain/core/messages";
import { Annotation } from "@langchain/langgraph";
import { isAgentRunStatus, isRecord } from "@v2/contracts";
import type { AgentRunStatus, Outcome } from "@v2/contracts";

import type { Plan } from "./plan";

export type AgentOutcome = {
  status: Exclude<AgentRunStatus, "running">;
  reason?: string;
};

export function isAgentOutcome(value: unknown): value is AgentOutcome {
  if (!isRecord(value)) return false;
  if (!isAgentRunStatus(value.status) || value.status === "running") return false;

  return value.reason === undefined || typeof value.reason === "string";
}

export type AuthorityVerdict = Outcome<
  Record<string, unknown>,
  { status: "stopped" | "aborted"; reason: string }
>;

export type AuthorityCheck = {
  check(): Promise<AuthorityVerdict>;
};

export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  outcome: Annotation<AgentOutcome | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  plan: Annotation<Plan | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
});
