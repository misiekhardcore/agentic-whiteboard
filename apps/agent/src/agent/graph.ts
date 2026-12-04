import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  HumanMessage,
  SystemMessage,
  ToolMessage,
  isAIMessage,
  isAIMessageChunk,
} from "@langchain/core/messages";
import type { BaseMessage, BaseMessageChunk } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { AgentRunStatus } from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import { cancelledToolResults, trimMessages } from "./messages";
import { reasoningTextOf } from "./reasoning";
import type { AgentRunContext, ToolCatalog } from "./tools";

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

export type AgentGraphDependencies = {
  model: BaseChatModel;
  catalog: ToolCatalog;
  authority: AuthorityCheck;
  checkpointer: BaseCheckpointSaver;
  run: AgentRunContext;
  emit?: (chunk: UIMessageChunk) => void;
  onUsage?: (usage: Usage) => void;
  signal?: AbortSignal;
  newId?: () => string;
  recursionLimit?: number;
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
].join(" ");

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

/**
 * LangGraph streams the model call, so a provider answers with a chunk
 * aggregate whose counts sit in `response_metadata`; a non-streaming call puts
 * the same numbers in `usage_metadata`. Both are read here, or the run row's
 * token usage stays zero for any provider that streams.
 */
function usageOf(message: BaseMessage): Usage | null {
  const usageMetadata = isAIMessage(message) ? message.usage_metadata : undefined;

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
  const reported = metadata.tokenUsage ?? metadata.usage;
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

function toolCallsOf(message: BaseMessage | undefined) {
  if (message === undefined) return [];
  return isAIMessage(message) ? (message.tool_calls ?? []) : [];
}

/**
 * What the model reads of a tool's result. The board's records are the panel's
 * to draw: the model gets the revision, the ids and the note, and stops paying
 * for every tldraw prop on the next call. The emitted event keeps the whole
 * output, because the browser needs the records.
 */
function modelFacing(output: unknown): unknown {
  if (typeof output !== "object" || output === null) return output;

  const copy = { ...(output as Record<string, unknown>) };
  delete copy.records;
  return copy;
}

export function createAgentGraph(dependencies: AgentGraphDependencies) {
  const { model, catalog, authority, run, signal } = dependencies;
  const definitions = catalog.definitions();
  // Bind the wire form the registry already derived. Binding the validator
  // schema instead re-serialized `$schema`, patterns and numeric bounds onto
  // every call after they had been trimmed.
  const boundModel =
    definitions.length > 0
      ? model.bindTools!(
          definitions.map((definition) => ({
            type: "function" as const,
            function: {
              name: definition.name,
              description: definition.description,
              parameters: definition.parameters,
            },
          })),
        )
      : model;

  async function reason(state: typeof AgentState.State) {
    const verdict = await authority.check();
    if (!verdict.ok) {
      return { outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome };
    }

    // Cancelled tool repairs were applied to the checkpoint before this turn
    // started, so the model only sees the current turn's input here.
    const response = await boundModel.invoke(
      [new SystemMessage(SYSTEM_PROMPT), ...trimMessages(state.messages)],
      { signal },
    );

    const usage = usageOf(response);
    if (usage !== null) dependencies.onUsage?.(usage);

    return { messages: [response] };
  }

  async function tools(state: typeof AgentState.State) {
    const last = state.messages.at(-1);
    const calls = toolCallsOf(last);
    const results = [];

    for (const call of calls) {
      // The same check stands in front of a read as in front of a write: a
      // person who has left the account does not keep reading its documents.
      const verdict = await authority.check();
      if (!verdict.ok) {
        return {
          messages: results,
          outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome,
        };
      }

      const toolCallId = call.id ?? "";
      dependencies.emit?.({
        type: "tool-input-available",
        toolCallId,
        toolName: call.name,
        input: call.args,
      });

      let result: Awaited<ReturnType<ToolCatalog["execute"]>>;
      try {
        result = await catalog.execute({ id: toolCallId, name: call.name, args: call.args }, run);
      } catch (error) {
        // A tool that throws is a failed result the model can react to; an
        // error outside the nodes belongs to the wrapper and ends the run.
        result = {
          ok: false,
          output: {
            ok: false,
            code: "unavailable",
            error: error instanceof Error ? error.message : "The tool failed.",
          },
        };
      }

      results.push(
        new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: JSON.stringify(modelFacing(result.output)),
          status: result.ok ? "success" : "error",
        }),
      );

      dependencies.emit?.({ type: "tool-output-available", toolCallId, output: result.output });
    }

    return { messages: results };
  }

  function next(state: typeof AgentState.State) {
    if (state.outcome !== null) return END;
    return toolCallsOf(state.messages.at(-1)).length > 0 ? "tools" : END;
  }

  return new StateGraph(AgentState)
    .addNode("reason", reason)
    .addNode("tools", tools)
    .addEdge(START, "reason")
    .addConditionalEdges("reason", next, ["tools", END])
    .addEdge("tools", "reason")
    .compile({ checkpointer: dependencies.checkpointer });
}

/** The person's text is the turn's only input; the transcript is the checkpoint. */
export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);
  const config = {
    configurable: { thread_id: dependencies.run.conversationId },
    recursionLimit: dependencies.recursionLimit ?? 12,
  };

  // Repair cancelled tool calls before the turn starts, so the provider sees
  // them in the correct order and reloaded history shows the cancelled results.
  const priorSnapshot = await graph.getState(config);
  const currentMessages = (priorSnapshot.values as { messages?: BaseMessage[] }).messages ?? [];
  const repairs = cancelledToolResults(currentMessages);
  if (repairs.length > 0) {
    await graph.updateState(config, { messages: repairs });
  }

  const stream = await graph.stream(
    {
      messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })],
      outcome: null,
    },
    { ...config, signal: dependencies.signal, streamMode: "messages" },
  );

  let textId: string | null = null;
  let reasoningId: string | null = null;
  const newId = dependencies.newId ?? (() => crypto.randomUUID());

  // A reasoning part closes when the answer it precedes begins, so each model
  // call paints its thinking above its own text, in the order it produced them.
  function endReasoning(): void {
    if (reasoningId === null) return;

    dependencies.emit?.({ type: "reasoning-end", id: reasoningId });
    reasoningId = null;
  }

  try {
    for await (const chunk of stream) {
      const [message] = chunk as [BaseMessageChunk | undefined, unknown];
      if (message === undefined || !isAIMessageChunk(message)) continue;

      const reasoning = reasoningTextOf(message);
      if (reasoning.length > 0) {
        if (reasoningId === null) {
          reasoningId = newId();
          dependencies.emit?.({ type: "reasoning-start", id: reasoningId });
        }
        dependencies.emit?.({ type: "reasoning-delta", id: reasoningId, delta: reasoning });
      }

      const content = typeof message.content === "string" ? message.content : "";
      if (content.length > 0) {
        endReasoning();

        if (textId === null) {
          textId = newId();
          dependencies.emit?.({ type: "text-start", id: textId });
        }
        dependencies.emit?.({ type: "text-delta", id: textId, delta: content });
      }
    }
  } catch (error) {
    // Catch the recursion limit error and record step-budget-exhausted.
    if (error instanceof Error && /recursion/i.test(error.message)) {
      endReasoning();
      if (textId !== null) dependencies.emit?.({ type: "text-end", id: textId });
      return { status: "failed", reason: "step-budget-exhausted" };
    }
    throw error;
  }

  endReasoning();
  if (textId !== null) dependencies.emit?.({ type: "text-end", id: textId });

  const snapshot = await graph.getState(config);
  const outcome = (snapshot.values as { outcome?: AgentOutcome | null }).outcome;

  return outcome ?? { status: "idle" };
}

export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState({
    configurable: { thread_id: dependencies.run.conversationId },
  });

  return (snapshot.values as { messages?: BaseMessage[] }).messages ?? [];
}
