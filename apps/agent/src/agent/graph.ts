import type { AgentRunStatus, AgentUiEvent, AgentUiMessage, AgentUiPart } from "@v2/contracts";

/** One tool the model may ask for, with the schema the registry derived. */
export type ToolSchema = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolCall = {
  id: string;
  name: string;
  input: unknown;
};

/**
 * The internal dialect. It is the only shape the checkpoint stores, and it is
 * translated to and from the provider inside this service.
 */
export type ChatMessage =
  | { role: "user"; id: string; text: string }
  | { role: "assistant"; id: string; text: string; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; ok: boolean; output: unknown };

export type ModelRequest = {
  messages: ChatMessage[];
  tools: ToolSchema[];
};

export type ModelEvent =
  { type: "text-delta"; delta: string } | { type: "tool-call"; call: ToolCall } | { type: "done" };

/** The one model port. The provider and its dialect live behind this. */
export type ModelPort = {
  stream(request: ModelRequest, options?: { signal?: AbortSignal }): AsyncIterable<ModelEvent>;
};

export type ToolExecution = { ok: boolean; output: unknown };

/** Tools are executed through the capability kernel, never directly. */
export type ToolPort = {
  schemas(): ToolSchema[];
  execute(call: ToolCall, run: AgentRunContext): Promise<ToolExecution>;
};

/** What the service knows about the turn it is running, from its row. */
export type AgentRunContext = {
  runId: string;
  conversationId: string;
  messageId: string;
  workspaceId: string | null;
  accountId: string;
  requestedByUserId: string;
};

export type AuthorityVerdict =
  { ok: true } | { ok: false; status: "stopped" | "aborted"; reason: string };

/**
 * The durable half of the graph: where the transcript is checkpointed, whether
 * the person may still act, and how the run row is closed.
 */
export type RunPersistence = {
  loadCheckpoint(
    conversationId: string,
  ): Promise<{ checkpointId: string; step: number; state: unknown } | null>;
  appendCheckpoint(input: {
    conversationId: string;
    checkpointId: string;
    parentId: string | null;
    step: number;
    state: { messages: ChatMessage[] };
  }): Promise<void>;
  /** Re-reads the person and their membership; a stopped run answers here too. */
  checkAuthority(run: AgentRunContext): Promise<AuthorityVerdict>;
  finish(
    run: AgentRunContext,
    status: Exclude<AgentRunStatus, "running">,
    reason?: string,
  ): Promise<void>;
};

export type AgentTurnDependencies = {
  model: ModelPort;
  tools: ToolPort;
  persistence: RunPersistence;
  emit: (event: AgentUiEvent) => void;
  newId: () => string;
  maxSteps?: number;
};

const DEFAULT_MAX_STEPS = 8;

function messagesOf(state: unknown): ChatMessage[] {
  if (typeof state !== "object" || state === null) return [];
  const messages = (state as { messages?: unknown }).messages;
  return Array.isArray(messages) ? (messages as ChatMessage[]) : [];
}

/**
 * The explicit graph. `reason` makes one model call carrying tool schemas only;
 * `act` executes what the model asked for; the conditional edge returns to
 * `reason` while calls remain. Every node saves a checkpoint, so the transcript
 * is the graph's own state and a restart resumes from it.
 */
export async function runAgentTurn(
  dependencies: AgentTurnDependencies,
  run: AgentRunContext,
  text: string,
): Promise<AgentRunStatus> {
  const { model, tools, persistence, emit, newId } = dependencies;
  const maxSteps = dependencies.maxSteps ?? DEFAULT_MAX_STEPS;

  const latest = await persistence.loadCheckpoint(run.conversationId);
  const messages = [...messagesOf(latest?.state)];
  let step = latest?.step ?? 0;
  let parentId = latest?.checkpointId ?? null;

  const save = async (): Promise<void> => {
    step += 1;
    const checkpointId = newId();
    await persistence.appendCheckpoint({
      conversationId: run.conversationId,
      checkpointId,
      parentId,
      step,
      state: { messages },
    });
    parentId = checkpointId;
  };

  const finish = async (
    status: Exclude<AgentRunStatus, "running">,
    reason?: string,
  ): Promise<AgentRunStatus> => {
    await persistence.finish(run, status, reason);
    emit(reason === undefined ? { type: "finish", status } : { type: "finish", status, reason });
    return status;
  };

  messages.push({ role: "user", id: run.messageId, text });
  await save();

  for (let superstep = 0; superstep < maxSteps; superstep += 1) {
    const beforeReason = await persistence.checkAuthority(run);
    if (!beforeReason.ok) return finish(beforeReason.status, beforeReason.reason);

    const assistantId = newId();
    let assistantText = "";
    const toolCalls: ToolCall[] = [];

    emit({ type: "start", messageId: assistantId });
    emit({ type: "text-start", id: assistantId });

    try {
      for await (const event of model.stream({ messages, tools: tools.schemas() })) {
        if (event.type === "text-delta") {
          assistantText += event.delta;
          emit({ type: "text-delta", id: assistantId, delta: event.delta });
          continue;
        }

        if (event.type === "tool-call") {
          toolCalls.push(event.call);
          emit({
            type: "tool-input-available",
            toolCallId: event.call.id,
            toolName: event.call.name,
            input: event.call.input,
          });
        }
      }
    } catch (error) {
      emit({ type: "text-end", id: assistantId });
      const message = error instanceof Error ? error.message : "The model call failed.";
      emit({ type: "error", errorText: message });
      return finish("failed", "model-error");
    }

    emit({ type: "text-end", id: assistantId });
    messages.push({ role: "assistant", id: assistantId, text: assistantText, toolCalls });
    await save();

    // A stop or a membership change that arrived during the model call is
    // still observed before the run claims to be finished.
    const afterReason = await persistence.checkAuthority(run);
    if (!afterReason.ok) return finish(afterReason.status, afterReason.reason);

    if (toolCalls.length === 0) return finish("idle");

    for (const call of toolCalls) {
      // The same check stands in front of a read as in front of a write: a
      // person who has left the account does not keep reading its documents.
      const beforeAct = await persistence.checkAuthority(run);
      if (!beforeAct.ok) return finish(beforeAct.status, beforeAct.reason);

      const execution = await tools.execute(call, run);
      messages.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        ok: execution.ok,
        output: execution.output,
      });
      await save();
      emit({ type: "tool-output-available", toolCallId: call.id, output: execution.output });
    }

    // The conditional edge: tool calls remain, so this is the hop back to reason.
  }

  return finish("failed", "step-budget-exhausted");
}

/**
 * The checkpoint reshaped for the edge. Tool calls and their results are parts
 * of the assistant reply, so the panel reads one message list and there is no
 * tool role on the wire.
 */
export function uiMessagesFromState(state: unknown): AgentUiMessage[] {
  const messages = messagesOf(state);
  const results = new Map<string, Extract<ChatMessage, { role: "tool" }>>();

  for (const message of messages) {
    if (message.role === "tool") results.set(message.toolCallId, message);
  }

  const rendered: AgentUiMessage[] = [];

  for (const message of messages) {
    if (message.role === "user") {
      rendered.push({
        id: message.id,
        role: "user",
        parts: [{ type: "text", text: message.text }],
      });
      continue;
    }

    if (message.role !== "assistant") continue;

    const parts: AgentUiPart[] = [];

    for (const call of message.toolCalls) {
      const result = results.get(call.id);
      parts.push(
        result === undefined
          ? {
              type: "tool-call",
              toolCallId: call.id,
              toolName: call.name,
              input: call.input,
            }
          : {
              type: "tool-call",
              toolCallId: call.id,
              toolName: call.name,
              input: call.input,
              output: result.output,
            },
      );
    }

    if (message.text.length > 0) parts.push({ type: "text", text: message.text });
    if (parts.length === 0) continue;

    // A model turn that called a tool and the turn that answered are one
    // message to the person reading the thread, so consecutive assistant
    // messages merge into the first one.
    const previous = rendered.at(-1);
    if (previous !== undefined && previous.role === "assistant") {
      previous.parts.push(...parts);
      continue;
    }

    rendered.push({ id: message.id, role: "assistant", parts });
  }

  return rendered;
}
