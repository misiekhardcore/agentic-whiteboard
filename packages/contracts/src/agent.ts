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

/** One part of a rendered message. Tool calls and results are parts of the reply. */
export type AgentUiPart =
  | { type: "text"; text: string }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      input: unknown;
      output?: unknown;
    };

/** What the panel renders: the checkpoint's messages, already shaped for the edge. */
export type AgentUiMessage = {
  id: string;
  role: "user" | "assistant";
  parts: AgentUiPart[];
};

/**
 * The one streaming protocol between the agent service and the web app. Both
 * sides import these names; no model-provider type or client crosses the edge.
 */
export type AgentUiEvent =
  | { type: "start"; messageId: string }
  | { type: "text-start"; id: string }
  | { type: "text-delta"; id: string; delta: string }
  | { type: "text-end"; id: string }
  | {
      type: "tool-input-available";
      toolCallId: string;
      toolName: string;
      input: unknown;
    }
  | { type: "tool-output-available"; toolCallId: string; output: unknown }
  | { type: "finish"; status: AgentRunStatus; reason?: string }
  | { type: "error"; errorText: string };

/** The history endpoint's body, read after a reload, a restart or in a new tab. */
export type AgentThread = {
  /** The newest run in this conversation, so the panel can stop it. */
  runId: string | null;
  messages: AgentUiMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
};
