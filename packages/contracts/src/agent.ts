import type { UIMessage } from "ai";

/**
 * A run's terminal state lives on its row: `running` while a process holds the
 * lease, then one of the other values. `interrupted` is the reaper's answer for
 * a lease that expired, so a killed process is distinct from a person's stop.
 */
export const AGENT_RUN_STATUSES = [
  "running",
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
 */
export type AgentThread = {
  /** The newest run in this conversation, so the panel can stop it. */
  runId: string | null;
  messages: UIMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
};
