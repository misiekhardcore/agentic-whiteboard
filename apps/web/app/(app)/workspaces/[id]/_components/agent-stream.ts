import type {
  AgentRunStatus,
  AgentThread,
  AgentUiEvent,
  AgentUiMessage,
  AgentUiPart,
} from "@v2/contracts";

export type AgentPanelState = {
  runId: string | null;
  messages: AgentUiMessage[];
  status: AgentRunStatus;
  abortReason: string | null;
  activeTextId: string | null;
};

export function initialStateFromThread(thread: AgentThread): AgentPanelState {
  return {
    runId: thread.runId,
    messages: thread.messages,
    status: thread.status,
    abortReason: thread.abortReason,
    activeTextId: null,
  };
}

function withMessage(
  state: AgentPanelState,
  id: string,
  update: (message: AgentUiMessage) => AgentUiMessage,
): AgentPanelState {
  const index = state.messages.findIndex((message) => message.id === id);
  if (index === -1) return state;

  const messages = [...state.messages];
  const current = messages[index];
  if (current === undefined) return state;
  messages[index] = update(current);
  return { ...state, messages };
}

function ensureAssistant(state: AgentPanelState, id: string): AgentPanelState {
  if (state.messages.some((message) => message.id === id)) return state;
  return {
    ...state,
    messages: [...state.messages, { id, role: "assistant", parts: [] }],
  };
}

function lastAssistantId(state: AgentPanelState): string | null {
  for (let index = state.messages.length - 1; index >= 0; index -= 1) {
    const message = state.messages[index];
    if (message?.role === "assistant") return message.id;
  }
  return null;
}

function appendText(parts: AgentUiPart[], delta: string): AgentUiPart[] {
  const last = parts.at(-1);
  if (last?.type === "text") {
    return [...parts.slice(0, -1), { type: "text", text: last.text + delta }];
  }
  return [...parts, { type: "text", text: delta }];
}

/**
 * The panel's view of the stream. It is a pure fold over the shared protocol,
 * so a reload (which seeds it from the checkpoint) and a live run render the
 * same thread.
 */
export function applyAgentEvent(state: AgentPanelState, event: AgentUiEvent): AgentPanelState {
  switch (event.type) {
    case "start": {
      const ensured = ensureAssistant(state, event.messageId);
      return { ...ensured, activeTextId: event.messageId, status: "running" };
    }

    case "text-start": {
      const ensured = ensureAssistant(state, event.id);
      return { ...ensured, activeTextId: event.id, status: "running" };
    }

    case "text-delta": {
      const ensured = ensureAssistant(state, event.id);
      return {
        ...withMessage(ensured, event.id, (message) => ({
          ...message,
          parts: appendText(message.parts, event.delta),
        })),
        status: "running",
      };
    }

    case "text-end":
      return { ...state, activeTextId: null };

    case "tool-input-available": {
      const target = state.activeTextId ?? lastAssistantId(state);
      const ensured =
        target === null
          ? ensureAssistant(state, `assistant-${event.toolCallId}`)
          : ensureAssistant(state, target);
      const id = target ?? `assistant-${event.toolCallId}`;

      return withMessage(ensured, id, (message) => ({
        ...message,
        parts: [
          ...message.parts,
          {
            type: "tool-call",
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            input: event.input,
          },
        ],
      }));
    }

    case "tool-output-available":
      return {
        ...state,
        messages: state.messages.map((message) => ({
          ...message,
          parts: message.parts.map((part) =>
            part.type === "tool-call" && part.toolCallId === event.toolCallId
              ? { ...part, output: event.output }
              : part,
          ),
        })),
      };

    case "finish":
      return {
        ...state,
        status: event.status,
        abortReason: event.reason ?? null,
        activeTextId: null,
      };

    case "error":
      return { ...state, status: "failed", abortReason: null, activeTextId: null };
  }
}

/** One line for a tool call: what it is doing now, and what it found. */
export function toolSummary(part: Extract<AgentUiPart, { type: "tool-call" }>): string {
  const reading =
    part.toolName === "doc.read" ? "Reading the document…" : `Running ${part.toolName}…`;
  if (part.output === undefined) return reading;

  if (typeof part.output === "object" && part.output !== null) {
    const output = part.output as { ok?: unknown; error?: unknown; blocks?: unknown };

    if (output.ok === false && typeof output.error === "string") return output.error;

    if (Array.isArray(output.blocks)) {
      const count = output.blocks.length;
      return `Read ${count} block${count === 1 ? "" : "s"}`;
    }
  }

  return part.toolName === "doc.read" ? "Read the document" : "Done";
}

function isAgentUiEvent(value: unknown): value is AgentUiEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

/** The SSE reader: the same stream a live run and a proxy both carry. */
export async function* readAgentEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AgentUiEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const data = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice("data:".length).trim())
          .join("");

        if (data.length === 0) continue;
        if (data === "[DONE]") return;

        try {
          const parsed: unknown = JSON.parse(data);
          if (isAgentUiEvent(parsed)) yield parsed;
        } catch {
          // A malformed frame is dropped; the next one can still render.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
