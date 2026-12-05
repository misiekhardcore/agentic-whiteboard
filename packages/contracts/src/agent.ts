import type { UIMessage } from "ai";

import type { ApprovalCard, ApprovalKind } from "./capability";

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
  return typeof value === "string" && (AGENT_RUN_STATUSES as readonly string[]).includes(value);
}

/**
 * The history endpoint's body. The messages are the AI SDK's own UI messages,
 * converted from the newest checkpoint by the agent service, so both processes
 * speak the same type the panel renders and no custom event protocol exists.
 * A parked call travels here too, so a reload shows the same card.
 */
export type AgentThread = {
  runId: string | null;
  messages: UIMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
  approvals: AgentApprovalView[];
};

/**
 * One parked agent call. The row is the durable half of the interrupt: the
 * checkpoint holds the suspended graph step, this row holds what the person is
 * being asked and what they answered.
 */
export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "expired"] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export type AgentApproval = {
  id: string;
  runId: string;
  conversationId: string;
  toolCallId: string;
  /** The capability's name, so the commit step cannot swap the operation. */
  capability: string;
  approval: ApprovalKind;
  /** The full input the commit will run with, run-supplied fields included. */
  input: unknown;
  card: ApprovalCard;
  status: ApprovalStatus;
  requestedByUserId: string;
  decidedByUserId: string | null;
  note: string | null;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
};

/**
 * The card as the person looking at it reads it. `canDecide` is re-derived for
 * the viewer: an approval is not an authority the approver did not already hold.
 */
export type AgentApprovalView = AgentApproval & { canDecide: boolean };

/** What the person answered on the card. */
export type ApprovalDecision = {
  decision: "approve" | "reject" | "revise";
  /** Required to revise: what the model should do differently. */
  note?: string;
};

export function isApprovalDecision(value: unknown): value is ApprovalDecision {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const decision = (value as { decision?: unknown }).decision;
  const note = (value as { note?: unknown }).note;

  if (decision !== "approve" && decision !== "reject" && decision !== "revise") return false;
  if (note !== undefined && typeof note !== "string") return false;

  return decision !== "revise" || (typeof note === "string" && note.trim().length > 0);
}
