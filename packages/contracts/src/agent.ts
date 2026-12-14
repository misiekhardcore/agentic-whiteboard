import type { UIMessage } from "ai";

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

export type AgentThread = {
  runId: string | null;
  messages: UIMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
  approvals: AgentApprovalView[];
};

export function readAgentThread(value: unknown): AgentThread | null {
  if (typeof value !== "object" || value === null) return null;

  const thread = value as Record<string, unknown>;
  const read =
    (thread.runId === null || typeof thread.runId === "string") &&
    Array.isArray(thread.messages) &&
    isAgentRunStatus(thread.status) &&
    (thread.abortReason === null || typeof thread.abortReason === "string") &&
    Array.isArray(thread.approvals);

  return read ? (thread as AgentThread) : null;
}

export type AgentApprovalView = {
  runId: string;
  toolCallId: string;
  capability: string;
  input: unknown;
  description: string;
  unavailableReason: string | null;
};

export const APPROVAL_DECISIONS = ["approve", "reject", "revise"] as const;

export type ApprovalDecisionKind = (typeof APPROVAL_DECISIONS)[number];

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
