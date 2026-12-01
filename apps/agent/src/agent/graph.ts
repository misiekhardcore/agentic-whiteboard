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

import { cancelledToolResults, modelView } from "./messages";
import type { AgentRunContext, ToolCatalog } from "./tools";

export type AgentOutcome = {
  status: Exclude<AgentRunStatus, "running">;
  reason?: string;
};

/** The durable half of the run: whether the person may still act. */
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
  "Answer the person's question from the workspace document. Read it with the",
  "`doc.read` tool before answering anything about its content; prefer the",
  "outline view and search when the document is long. If the tool cannot find",
  "what was asked for, say so plainly.",
  "You never write to the document in this version: propose nothing as done.",
].join(" ");

function toolCallsOf(message: BaseMessage | undefined) {
  if (message === undefined) return [];
  return isAIMessage(message) ? (message.tool_calls ?? []) : [];
}

/**
 * The explicit graph. `reason` checks authority, closes dangling tool calls,
 * builds the model's view of the thread and makes one model call with the
 * registry's tools bound. `tools` checks authority again, then executes each
 * call through the kernel. The conditional edge returns to `reason` while tool
 * calls remain and ends otherwise.
 */
export function createAgentGraph(dependencies: AgentGraphDependencies) {
  const { model, catalog, authority, run, signal } = dependencies;
  const definitions = catalog.definitions();
  const boundModel = definitions.length > 0 ? model.bindTools!(definitions) : model;

  async function reason(state: typeof AgentState.State) {
    const verdict = await authority.check();
    if (!verdict.ok) {
      return { outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome };
    }

    const repairs = cancelledToolResults(state.messages);
    const history = [...state.messages, ...repairs];

    const response = await boundModel.invoke(
      [new SystemMessage(SYSTEM_PROMPT), ...modelView(history)],
      { signal },
    );

    const usage = response.usage_metadata;
    if (usage !== undefined) {
      dependencies.onUsage?.({
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
      });
    }

    return { messages: [...repairs, response] };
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
          content: JSON.stringify(result.output),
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

/**
 * Runs one turn of the graph with the person's message as its only input. The
 * transcript is the checkpointed graph state; nothing else stores it.
 */
export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);
  const config = {
    configurable: { thread_id: dependencies.run.conversationId },
    recursionLimit: dependencies.recursionLimit ?? 12,
  };

  const stream = await graph.stream(
    { messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })] },
    { ...config, signal: dependencies.signal, streamMode: "messages" },
  );

  let textId: string | null = null;
  const newId = dependencies.newId ?? (() => crypto.randomUUID());

  for await (const chunk of stream) {
    const [message] = chunk as [BaseMessageChunk | undefined, unknown];
    if (message === undefined || !isAIMessageChunk(message)) continue;

    const content = typeof message.content === "string" ? message.content : "";
    if (content.length > 0) {
      if (textId === null) {
        textId = newId();
        dependencies.emit?.({ type: "text-start", id: textId });
      }
      dependencies.emit?.({ type: "text-delta", id: textId, delta: content });
    }
  }

  if (textId !== null) dependencies.emit?.({ type: "text-end", id: textId });

  const snapshot = await graph.getState(config);
  const outcome = (snapshot.values as { outcome?: AgentOutcome | null }).outcome;

  return outcome ?? { status: "idle" };
}

/** The conversation's newest checkpoint, shaped for the panel. */
export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState({
    configurable: { thread_id: dependencies.run.conversationId },
  });

  return (snapshot.values as { messages?: BaseMessage[] }).messages ?? [];
}
