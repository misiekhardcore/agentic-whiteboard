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

export const AGENT_THREAD_SCHEMA_VERSION = 1;

export const AGENT_THREAD_VERSION_UNSUPPORTED =
  "The agent service is a different version from this app, so this conversation cannot be read. Reload the page. If this message stays, ask an administrator to update both together.";

export type AgentThread = {
  schemaVersion: number;
  runId: string | null;
  messages: UIMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
  approvals: AgentApprovalView[];
};

export type AgentThreadRead =
  | { state: "read"; thread: AgentThread }
  | { state: "unsupported-version"; message: string }
  | { state: "unreadable" };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function looksLikeThread(value: Record<string, unknown>): boolean {
  return isAgentRunStatus(value.status) && Array.isArray(value.messages);
}

function isAgentThread(value: Record<string, unknown>): value is AgentThread {
  return (
    value.schemaVersion === AGENT_THREAD_SCHEMA_VERSION &&
    (value.runId === null || typeof value.runId === "string") &&
    Array.isArray(value.messages) &&
    isAgentRunStatus(value.status) &&
    (value.abortReason === null || typeof value.abortReason === "string") &&
    Array.isArray(value.approvals)
  );
}

export function readAgentThread(value: unknown): AgentThreadRead {
  const payload = asRecord(value);

  if (payload === null || !looksLikeThread(payload)) return { state: "unreadable" };

  if (payload.schemaVersion !== AGENT_THREAD_SCHEMA_VERSION) {
    return { state: "unsupported-version", message: AGENT_THREAD_VERSION_UNSUPPORTED };
  }

  return isAgentThread(payload) ? { state: "read", thread: payload } : { state: "unreadable" };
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
