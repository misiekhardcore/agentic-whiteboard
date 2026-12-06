import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import {
  Annotation,
  Command,
  END,
  Send,
  START,
  StateGraph,
  interrupt,
  isGraphInterrupt,
} from "@langchain/langgraph";
import type { AgentRunStatus, Refusal, Result } from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import { cancelledToolResults, trimMessages } from "./messages";
import { reasoningTextOf } from "./reasoning";
import type { AgentRunContext, ToolCatalog, ToolResult } from "./tools";

export type AgentOutcome = {
  status: Exclude<AgentRunStatus, "running">;
  reason?: string;
};

export type AuthorityVerdict =
  { ok: true } | { ok: false; status: "stopped" | "aborted"; reason: string };

export type AuthorityCheck = {
  check(): Promise<AuthorityVerdict>;
};

export type Usage = { inputTokens: number; outputTokens: number };

export type ResumeAnswer = {
  toolCallId: string;
  decision: "approve" | "reject" | "revise";
  message?: string;
};

export type AgentGraphDependencies = {
  model: BaseChatModel;
  catalog: ToolCatalog;
  authority: AuthorityCheck;
  checkpointer: BaseCheckpointSaver;
  run: AgentRunContext;
  emit?: (chunk: UIMessageChunk) => void;
  onUsage?: (usage: Usage) => void;
  now?: () => Date;
  signal?: AbortSignal;
  newId?: () => string;
  recursionLimit?: number;
  approverUserId?: string | null;
};

const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  outcome: Annotation<AgentOutcome | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
});

const SYSTEM_PROMPT = [
  "You are the agent inside a collaborative whiteboard workspace.",
  "Read with `doc.read` before answering about the document, and with",
  "`canvas.read` before changing the canvas. If a tool cannot find what was",
  "asked for, say so plainly.",
  "You may add a block with `doc.append` and rewrite one with `doc.replace`:",
  "the workspace and the request key are supplied for you, so never invent them.",
  "If a tool refuses or a person declines, say plainly that nothing changed and why.",
].join(" ");

type ToolApproval = {
  id: string;
  value: {
    type: "tool_approval";
    tool_call_id: string;
    name: string;
    args: Record<string, unknown>;
    description: string;
  };
};

export type PendingApproval = {
  toolCallId: string;
  capability: string;
  args: Record<string, unknown>;
  description: string;
};

type Snapshot = {
  values?: { messages?: BaseMessage[]; outcome?: AgentOutcome | null };
  next?: string[];
  tasks?: { id: string; name: string; interrupts?: ToolApproval[] }[];
};

type AgentGraph = {
  invoke(
    input: unknown,
    config: unknown,
  ): Promise<{ messages?: BaseMessage[]; outcome?: AgentOutcome | null; __interrupt__?: unknown }>;
  getState(config: unknown): Promise<Snapshot>;
  updateState(config: unknown, values: unknown): Promise<unknown>;
};

type ReportedUsage = {
  input_tokens?: number;
  output_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

function usageOf(message: BaseMessage): Usage | null {
  const usageMetadata = (
    message as { usage_metadata?: { input_tokens: number; output_tokens: number } }
  ).usage_metadata;

  if (usageMetadata !== undefined) {
    return {
      inputTokens: usageMetadata.input_tokens,
      outputTokens: usageMetadata.output_tokens,
    };
  }

  const metadata = message.response_metadata as {
    usage?: ReportedUsage;
    tokenUsage?: ReportedUsage;
  };
  const reported = metadata?.tokenUsage ?? metadata?.usage;
  if (reported === undefined) return null;

  const inputTokens =
    reported.input_tokens ??
    reported.prompt_tokens ??
    reported.inputTokens ??
    reported.promptTokens;
  const outputTokens =
    reported.output_tokens ??
    reported.completion_tokens ??
    reported.outputTokens ??
    reported.completionTokens;

  if (typeof inputTokens !== "number" || typeof outputTokens !== "number") return null;

  return { inputTokens, outputTokens };
}

function refused(error: string, code: Refusal["code"] = "forbidden"): Result<object> {
  return { ok: false, code, error };
}

function modelFacing(output: unknown): unknown {
  if (typeof output !== "object" || output === null) return output;

  const copy = { ...(output as Record<string, unknown>) };
  delete copy.records;
  return copy;
}

function toolResult(call: { id: string; name: string }, result: ToolResult): ToolMessage {
  return new ToolMessage({
    tool_call_id: call.id,
    name: call.name,
    content: JSON.stringify(modelFacing(result.output)),
    status: result.ok ? "success" : "error",
  });
}

class RunEnded extends Error {
  constructor(readonly outcome: AgentOutcome) {
    super(outcome.reason ?? outcome.status);
    this.name = "RunEnded";
  }
}

function endingOrThrow(dependencies: AgentGraphDependencies, error: unknown): AgentOutcome | never {
  const ended = endingIn(error);
  if (ended !== null) return ended;

  if (/recursion/i.test(messageChain(error))) {
    return { status: "failed", reason: "step-budget-exhausted" };
  }

  throw error;
}

function endingIn(error: unknown): AgentOutcome | null {
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current !== undefined && current !== null; depth += 1) {
    if (current instanceof RunEnded) return current.outcome;

    const carried = (current as { outcome?: AgentOutcome }).outcome;
    if (carried !== undefined && typeof carried.status === "string") return carried;

    current = (current as { cause?: unknown }).cause;
  }

  return null;
}

function messageChain(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
    messages.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }

  return messages.join(" | ");
}

function pendingOf(snapshot: Snapshot): ToolApproval[] {
  return (snapshot.tasks ?? [])
    .flatMap((task) => task.interrupts ?? [])
    .filter((interrupt): interrupt is ToolApproval => interrupt.value?.type === "tool_approval");
}

function configOf(dependencies: AgentGraphDependencies): Record<string, unknown> {
  return {
    configurable: { thread_id: dependencies.run.conversationId },
    recursionLimit: dependencies.recursionLimit ?? 12,
  };
}

function toolCallsOf(message: BaseMessage | undefined) {
  if (message === undefined) return [];
  return (
    (message as { tool_calls?: { id?: string; name: string; args: Record<string, unknown> }[] })
      .tool_calls ?? []
  );
}

function declineMessageFor(description: string, note: string | null): string {
  const theirNote = note === null ? "" : ` Their note: ${note}`;
  return `The person did not approve: ${description} Nothing was changed.${theirNote}`;
}

export function createAgentGraph(dependencies: AgentGraphDependencies): AgentGraph {
  const { model, catalog, authority, run, signal } = dependencies;
  const definitions = catalog.definitions();
  // LangChain's `convertToOpenAITool` only wraps LangChain tools; a plain
  // function definition is passed through unchanged, so hand it the OpenAI tool
  // shape (`{ type: "function", function: {...} }`) it expects on the wire.
  const openAiTools =
    definitions.length > 0
      ? definitions.map((definition) => ({
          type: "function",
          function: {
            name: definition.name,
            description: definition.description,
            parameters: definition.parameters,
          },
        }))
      : [];
  const boundModel = openAiTools.length > 0 ? model.bindTools!(openAiTools) : model;
  const newId = dependencies.newId ?? (() => crypto.randomUUID());

  async function reason(state: typeof AgentState.State) {
    const verdict = await authority.check();
    if (!verdict.ok) {
      return { outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome };
    }

    const response = await boundModel.invoke(
      [new SystemMessage(SYSTEM_PROMPT), ...trimMessages(state.messages)],
      { signal },
    );

    const usage = usageOf(response);
    if (usage !== null) dependencies.onUsage?.(usage);

    const reasoning = reasoningTextOf(response);
    if (reasoning.length > 0) {
      const rid = newId();
      dependencies.emit?.({ type: "reasoning-start", id: rid });
      dependencies.emit?.({ type: "reasoning-delta", id: rid, delta: reasoning });
      dependencies.emit?.({ type: "reasoning-end", id: rid });
    }

    const content =
      typeof (response as { content?: unknown }).content === "string"
        ? (response as { content: string }).content
        : "";
    if (content.length > 0) {
      const tid = newId();
      dependencies.emit?.({ type: "text-start", id: tid });
      dependencies.emit?.({ type: "text-delta", id: tid, delta: content });
      dependencies.emit?.({ type: "text-end", id: tid });
    }

    return { messages: [response] };
  }

  async function tools(payload: {
    call: { id?: string; name: string; args: Record<string, unknown> };
  }) {
    const call = payload.call;
    const toolCallId = call.id ?? "";

    const verdict = await authority.check();
    if (!verdict.ok) {
      return {
        messages: [],
        outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome,
      };
    }

    let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
    try {
      prepared = await catalog.prepare({ id: toolCallId, name: call.name, args: call.args }, run);
    } catch (error) {
      const result: ToolResult = {
        ok: false,
        output: refused(error instanceof Error ? error.message : "The tool failed.", "unavailable"),
      };
      dependencies.emit?.({
        type: "tool-input-available",
        toolCallId,
        toolName: call.name,
        input: call.args,
      });
      const tm = toolResult({ id: toolCallId, name: call.name }, result);
      dependencies.emit?.({ type: "tool-output-available", toolCallId, output: result.output });
      return { messages: [tm] };
    }

    if (prepared.kind === "refused") {
      dependencies.emit?.({
        type: "tool-input-available",
        toolCallId,
        toolName: call.name,
        input: call.args,
      });
      const tm = toolResult({ id: toolCallId, name: call.name }, prepared.result);
      dependencies.emit?.({
        type: "tool-output-available",
        toolCallId,
        output: prepared.result.output,
      });
      return { messages: [tm] };
    }

    const pc = prepared.prepared;
    const isGated = pc.approval !== null;

    dependencies.emit?.({
      type: "tool-input-available",
      toolCallId,
      toolName: call.name,
      input: call.args,
    });

    if (!isGated) {
      let result: ToolResult;
      try {
        result = await catalog.execute(pc, run);
      } catch (error) {
        result = {
          ok: false,
          output: refused(
            error instanceof Error ? error.message : "The tool failed.",
            "unavailable",
          ),
        };
      }
      const tm = toolResult({ id: toolCallId, name: call.name }, result);
      dependencies.emit?.({ type: "tool-output-available", toolCallId, output: result.output });
      return { messages: [tm] };
    }

    const card = pc.card;
    const description = card
      ? `${card.title} — ${card.target}. ${card.consequence}`
      : `${call.name} waits for your approval.`;

    const value = {
      type: "tool_approval" as const,
      tool_call_id: toolCallId,
      name: call.name,
      args: pc.args,
      description,
    };

    const decision: { type: string; message?: string } | undefined = interrupt(value);

    if (decision?.type === "approve") {
      const approverUserId = dependencies.approverUserId ?? run.requestedByUserId;
      let result: ToolResult;
      try {
        result = await catalog.commit({ prepared: pc, approverUserId, run });
      } catch (error) {
        result = {
          ok: false,
          output: refused(
            error instanceof Error ? error.message : "The tool failed.",
            "unavailable",
          ),
        };
      }
      const tm = toolResult({ id: toolCallId, name: call.name }, result);
      dependencies.emit?.({ type: "tool-output-available", toolCallId, output: result.output });
      return { messages: [tm] };
    } else {
      const note = decision?.message ?? null;
      const message = declineMessageFor(description, note);
      const tm = new ToolMessage({
        tool_call_id: toolCallId,
        name: call.name,
        content: message,
        status: "error",
      });
      dependencies.emit?.({
        type: "tool-output-available",
        toolCallId,
        output: { ok: false, code: "forbidden", error: message },
      });
      return { messages: [tm] };
    }
  }

  function routeReason(state: typeof AgentState.State) {
    if (state.outcome !== null) return END;
    const last = state.messages.at(-1);
    const calls = toolCallsOf(last);
    if (calls.length === 0) return END;
    return calls.map((call) => new Send("tools", { call }));
  }

  return new StateGraph(AgentState)
    .addNode("reason", reason)
    .addNode("tools", tools)
    .addEdge(START, "reason")
    .addConditionalEdges("reason", routeReason)
    .addEdge("tools", "reason")
    .compile({ checkpointer: dependencies.checkpointer }) as unknown as AgentGraph;
}

export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);
  const config = configOf(dependencies);

  const prior = await graph.getState(config);
  const repairs = cancelledToolResults(prior.values?.messages ?? []);
  if (repairs.length > 0) {
    await graph.updateState(config, { messages: repairs });
  }

  let finalState: {
    messages?: BaseMessage[];
    outcome?: AgentOutcome | null;
    __interrupt__?: unknown;
  };
  try {
    finalState = await graph.invoke(
      {
        messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })],
        outcome: null,
      },
      { ...config, signal: dependencies.signal },
    );
  } catch (error) {
    if (isGraphInterrupt(error)) {
      return { status: "awaiting_approval" };
    }
    return endingOrThrow(dependencies, error);
  }

  if (finalState.__interrupt__ !== undefined) {
    return { status: "awaiting_approval" };
  }

  const outcome = finalState.outcome ?? null;
  return outcome ?? { status: "idle" };
}

export async function resumeAgentTurn(
  dependencies: AgentGraphDependencies,
  answer: ResumeAnswer,
): Promise<AgentOutcome> {
  const graph = createAgentGraph({
    ...dependencies,
    approverUserId: dependencies.run.requestedByUserId,
  });
  const config = configOf(dependencies);
  const snapshot = await graph.getState(config);
  const target = pendingOf(snapshot).find(
    (interrupt) => interrupt.value.tool_call_id === answer.toolCallId,
  );

  if (target === undefined) return { status: "idle" };

  const payload =
    answer.decision === "approve"
      ? { type: "approve" as const }
      : { type: "reject" as const, message: answer.message ?? "" };

  let finalState: {
    messages?: BaseMessage[];
    outcome?: AgentOutcome | null;
    __interrupt__?: unknown;
  };
  try {
    finalState = await graph.invoke(new Command({ resume: { [target.id]: payload } }), {
      ...config,
      signal: dependencies.signal,
    });
  } catch (error) {
    if (isGraphInterrupt(error)) {
      return { status: "awaiting_approval" };
    }
    return endingOrThrow(dependencies, error);
  }

  if (finalState.__interrupt__ !== undefined) {
    return { status: "awaiting_approval" };
  }

  const outcome = finalState.outcome ?? null;
  return outcome ?? { status: "idle" };
}

export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState(configOf(dependencies));

  return snapshot.values?.messages ?? [];
}

export async function pendingApprovals(
  dependencies: AgentGraphDependencies,
): Promise<PendingApproval[]> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState(configOf(dependencies));

  return pendingOf(snapshot).map((interrupt) => ({
    toolCallId: interrupt.value.tool_call_id,
    capability: interrupt.value.name,
    args: interrupt.value.args,
    description: interrupt.value.description,
  }));
}
