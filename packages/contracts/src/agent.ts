import type { UIMessage } from "ai";

/**
 * A run's terminal state lives on its row: `running` while a process holds the
 * lease, then one of the other values. `interrupted` is the reaper's answer for
 * a lease that expired, so a killed process is distinct from a person's stop.
 */
export const AGENT_RUN_STATUSES = [
  "running",
  "awaiting_approval",
  "idle",
  "interrupted",
  "stopped",
  "aborted",
  "failed",
] as const;

export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export function isAgentRunStatus(value: unknown): value is AgentRunStatus {
  return AGENT_RUN_STATUSES.some((status) => status === value);
}

/**
 * The history endpoint's body. The messages are the AI SDK's own UI messages,
 * converted from the newest checkpoint by the agent service, so both processes
 * speak the same type the panel renders and no custom event protocol exists.
 */
export type AgentThread = {
  runId: string | null;
  messages: UIMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
  approvals: AgentApprovalView[];
};

/**
 * A parked call as the person looking at it reads it, rebuilt from the
 * checkpoint's interrupt. The description is the capability's own, the same one
 * the model reads in the tool definition.
 */
export type AgentApprovalView = {
  runId: string;
  toolCallId: string;
  capability: string;
  /** The full input the commit will run with, run-supplied fields included. */
  input: unknown;
  description: string;
};

export const APPROVAL_DECISIONS = ["approve", "reject", "revise"] as const;

export type ApprovalDecisionKind = (typeof APPROVAL_DECISIONS)[number];

/** What the person answered on the card. A revise carries its note. */
export type ApprovalDecision = {
  decision: ApprovalDecisionKind;
  note?: string;
};

export function isApprovalDecision(value: unknown): value is ApprovalDecision {
  if (typeof value !== "object" || value === null) return false;

  const { decision, note } = value as { decision?: unknown; note?: unknown };
  return (
    APPROVAL_DECISIONS.includes(decision as ApprovalDecisionKind) &&
    (note === undefined || typeof note === "string")
  );
}
