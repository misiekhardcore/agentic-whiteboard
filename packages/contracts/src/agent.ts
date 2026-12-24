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
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUiMessage(value: unknown): value is UIMessage {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string") return false;
  if (value.role !== "system" && value.role !== "user" && value.role !== "assistant") return false;
  return Array.isArray(value.parts);
}

export function readAgentThread(value: unknown): AgentThread | null {
  if (!isRecord(value)) return null;

  const { runId, messages, status, abortReason } = value;
  if (runId !== null && typeof runId !== "string") return null;
  if (!Array.isArray(messages) || !messages.every((message) => isUiMessage(message))) return null;
  if (!isAgentRunStatus(status)) return null;
  if (abortReason !== null && typeof abortReason !== "string") return null;

  return { runId, messages, status, abortReason };
}

export const APPROVAL_DECISIONS = ["approve", "reject", "revise"] as const;

export type ApprovalDecisionKind = (typeof APPROVAL_DECISIONS)[number];

export type ApprovalDecision = {
  decision: ApprovalDecisionKind;
  note?: string;
};

export function isApprovalDecision(value: unknown): value is ApprovalDecision {
  if (!isRecord(value)) return false;

  const { decision, note } = value;
  return (
    APPROVAL_DECISIONS.some((kind) => kind === decision) &&
    (note === undefined || typeof note === "string")
  );
}
