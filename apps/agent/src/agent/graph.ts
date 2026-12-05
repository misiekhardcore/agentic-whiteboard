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
import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import type {
  AgentRunStatus,
  ApprovalCard,
  ApprovalDecision,
  Refusal,
  Result,
} from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import type { ApprovalStore } from "./approvals";
import { cancelledToolResults, trimMessages } from "./messages";
import { reasoningTextOf } from "./reasoning";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";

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

/** What the person answered, with who answered it read from the session. */
export type ResumeDecision = ApprovalDecision & { decidedByUserId: string };

/**
 * Where the parked call is, as the checkpoint holds it between the interrupt
 * and the resume: the row to read, the tool call to answer and the name the
 * model called. The question itself — the card, the capability, the exact
 * input — lives in the row alone, so the two cannot disagree.
 */
type Gate = {
  approvalId: string;
  toolCallId: string;
  name: string;
};

export type AgentGraphDependencies = {
  model: BaseChatModel;
  catalog: ToolCatalog;
  authority: AuthorityCheck;
  checkpointer: BaseCheckpointSaver;
  approvals: ApprovalStore;
  run: AgentRunContext;
  emit?: (chunk: UIMessageChunk) => void;
  onUsage?: (usage: Usage) => void;
  now?: () => Date;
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
  /** The calls the model asked for that are not answered yet, oldest first. */
  pending: Annotation<ToolCall[]>({
    reducer: (_left, right) => right,
    default: () => [],
  }),
  /** Set by the tools node for the call the gate parked. */
  gate: Annotation<Gate | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  decision: Annotation<ResumeDecision | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  /** How many times a person has asked this run to revise an agent write. */
  revisions: Annotation<number>({
    reducer: (_left, right) => right,
    default: () => 0,
  }),
});

const SYSTEM_PROMPT = [
  "You are the agent inside a collaborative whiteboard workspace.",
  "Read with `doc.read` before answering about the document, and with",
  "`canvas.read` before changing the canvas. If a tool cannot find what was",
  "asked for, say so plainly.",
  "You may add a block with `doc.append` and rewrite one with `doc.replace`:",
  "the workspace and the request key are supplied for you, so never invent them.",
  "Archiving a workspace waits for the person's approval; do not say it is done",
  "until a tool result says it was applied. If a tool refuses, a person declines",
  "or an approval expires, say plainly that nothing changed and why.",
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

function toolCallsOf(message: BaseMessage | undefined): ToolCall[] {
  if (message === undefined || !isAIMessage(message)) return [];

  return (message.tool_calls ?? []).map((call) => ({
    id: call.id ?? "",
    name: call.name,
    args: call.args,
  }));
}

function refused(error: string, code: Refusal["code"] = "forbidden"): Result<object> {
  return { ok: false, code, error };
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

function toolResult(gate: { toolCallId: string; name: string }, result: ToolResult): ToolMessage {
  return new ToolMessage({
    tool_call_id: gate.toolCallId,
    name: gate.name,
    content: JSON.stringify(modelFacing(result.output)),
    status: result.ok ? "success" : "error",
  });
}

export function createAgentGraph(dependencies: AgentGraphDependencies) {
  const { model, catalog, authority, approvals, run, signal } = dependencies;
  const definitions = catalog.definitions();
  // Bind the wire form the registry already derived. Binding the validator
  // schema instead re-serialized `$schema`, patterns and numeric bounds onto
  // every call after they had been trimmed.
  /**
   * The card is read from the approval row, never from the checkpoint: the
   * person answers what the commit will re-read, not a copy taken earlier.
   */
  async function cardOf(gate: Gate): Promise<ApprovalCard> {
    const approval = await approvals.get(gate.approvalId);
    if (approval === null) {
      throw new Error("the parked approval is no longer on record");
    }

    return approval.card;
  }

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
      return {
        outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome,
        pending: [],
      };
    }

    // Cancelled tool repairs were applied to the checkpoint before this turn
    // started, so the model only sees the current turn's input here.
    const response = await boundModel.invoke(
      [new SystemMessage(SYSTEM_PROMPT), ...trimMessages(state.messages)],
      { signal },
    );

    const usage = usageOf(response);
    if (usage !== null) dependencies.onUsage?.(usage);

    return {
      messages: [response],
      pending: toolCallsOf(response),
      gate: null,
      decision: null,
    };
  }

  async function tools(state: typeof AgentState.State) {
    const [call, ...rest] = state.pending;
    if (call === undefined) return { pending: [] };

    // The same check stands in front of a read as in front of a write: a
    // person who has left the account does not keep reading its documents.
    const verdict = await authority.check();
    if (!verdict.ok) {
      return {
        messages: [],
        pending: [],
        outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome,
      };
    }

    dependencies.emit?.({
      type: "tool-input-available",
      toolCallId: call.id,
      toolName: call.name,
      input: call.args,
    });

    let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
    try {
      prepared = await catalog.prepare(call, run);
    } catch (error) {
      // A tool that throws is a failed result the model can react to; an error
      // outside the nodes belongs to the wrapper and ends the run.
      prepared = {
        kind: "refused",
        result: {
          ok: false,
          output: refused(
            error instanceof Error ? error.message : "The tool failed.",
            "unavailable",
          ),
        },
      };
    }

    if (prepared.kind === "refused") {
      dependencies.emit?.({
        type: "tool-output-available",
        toolCallId: call.id,
        output: prepared.result.output,
      });

      return {
        messages: [toolResult({ toolCallId: call.id, name: call.name }, prepared.result)],
        pending: rest,
        gate: null,
      };
    }

    // A declared approval parks before anything runs: the row is written first,
    // then the node suspends, so the card survives a reload and any process can
    // resume it.
    if (prepared.prepared.approval !== null && prepared.prepared.card !== null) {
      const approval = await approvals.park({
        run,
        toolCallId: call.id,
        capability: prepared.prepared.name,
        approval: prepared.prepared.approval,
        args: prepared.prepared.args,
        card: prepared.prepared.card,
      });

      return {
        pending: rest,
        gate: {
          approvalId: approval.id,
          toolCallId: call.id,
          name: call.name,
        },
        decision: null,
      };
    }

    const result = await catalog.execute(prepared.prepared, run);
    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId: call.id,
      output: result.output,
    });

    return {
      messages: [toolResult({ toolCallId: call.id, name: call.name }, result)],
      pending: rest,
      gate: null,
    };
  }

  async function approve(state: typeof AgentState.State) {
    const gate = state.gate;
    if (gate === null) {
      throw new Error("the graph reached approve without a parked call");
    }

    // The suspended step: `interrupt` returns the person's answer on resume,
    // and its payload is what a reloaded card renders. The card is read here
    // rather than carried through the checkpoint, so a resumed node still
    // shows exactly what the commit will read.
    const approval = await approvals.get(gate.approvalId);
    if (approval === null) {
      // Nothing durable is left to ask about. Answering the model's call keeps
      // the transcript whole, where throwing would fail the run over a row that
      // no longer exists; nothing is applied either way.
      const output = refused(
        "The approval for this change is no longer on record. Nothing was changed.",
      );
      dependencies.emit?.({ type: "tool-output-available", toolCallId: gate.toolCallId, output });

      return {
        messages: [toolResult(gate, { ok: false, output })],
        gate: null,
        decision: null,
        outcome: { status: "idle" } satisfies AgentOutcome,
      };
    }

    const decision = interrupt<{ approvalId: string; card: ApprovalCard }, ResumeDecision>({
      approvalId: gate.approvalId,
      card: approval.card,
    });

    return { decision };
  }

  async function commit(state: typeof AgentState.State) {
    const gate = state.gate;
    if (gate === null) return { gate: null, decision: null };

    const refuse = (error: string, code: Refusal["code"] = "forbidden") => {
      const output = refused(error, code);
      dependencies.emit?.({
        type: "tool-output-available",
        toolCallId: gate.toolCallId,
        output,
      });

      return {
        messages: [toolResult(gate, { ok: false, output })],
        gate: null,
        decision: null,
        pending: state.pending,
      };
    };

    const approval = await approvals.get(gate.approvalId);
    if (approval === null) {
      return refuse("This change has no approval on record, so nothing was applied.");
    }
    if (approval.status !== "approved") {
      return refuse("The person did not approve this change, so nothing was applied.");
    }
    if (approval.expiresAt.getTime() <= (dependencies.now?.() ?? new Date()).getTime()) {
      return refuse("This approval expired before it was applied.", "conflict");
    }

    const result = await catalog.commit({ approval, run });
    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId: gate.toolCallId,
      output: result.output,
    });

    return {
      messages: [toolResult(gate, result)],
      gate: null,
      decision: null,
      pending: state.pending,
    };
  }

  async function reject(state: typeof AgentState.State) {
    const gate = state.gate;
    if (gate === null) return { gate: null, decision: null };

    const card = await cardOf(gate);
    const note = state.decision?.note === undefined ? "" : ` Their note: ${state.decision.note}`;
    const output = refused(
      `The person did not approve "${card.title}" for ${card.target}. Nothing was changed.${note}`,
    );

    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId: gate.toolCallId,
      output,
    });

    return {
      messages: [toolResult(gate, { ok: false, output })],
      gate: null,
      decision: null,
      pending: state.pending,
    };
  }

  async function revise(state: typeof AgentState.State) {
    const gate = state.gate;
    if (gate === null) return { gate: null, decision: null };

    const card = await cardOf(gate);
    const note = state.decision?.note ?? "";
    const revisions = state.revisions + 1;

    // Two replans is the budget: a third asking is the disagreement, not more
    // work for the model to guess at.
    const output = refused(
      state.revisions >= 2
        ? `The person asked you to revise this change twice and this is their final answer: ${note}. Nothing was changed. Do not propose this change again.`
        : `The person asked you to revise "${card.title}" for ${card.target}: ${note}. Nothing was changed. Propose a different change.`,
    );

    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId: gate.toolCallId,
      output,
    });

    return {
      revisions,
      messages: [toolResult(gate, { ok: false, output })],
      gate: null,
      decision: null,
      pending: state.pending,
    };
  }

  function afterReason(state: typeof AgentState.State) {
    if (state.outcome !== null) return END;
    return state.pending.length > 0 ? "tools" : END;
  }

  function afterTools(state: typeof AgentState.State) {
    if (state.gate !== null) return "approve";
    return state.pending.length > 0 ? "tools" : "reason";
  }

  function afterApproval(state: typeof AgentState.State) {
    if (state.outcome !== null) return END;

    switch (state.decision?.decision) {
      case "approve":
        return "commit";
      case "reject":
        return "reject";
      default:
        return "revise";
    }
  }

  function afterAnswer(state: typeof AgentState.State) {
    return state.pending.length > 0 ? "tools" : "reason";
  }

  return new StateGraph(AgentState)
    .addNode("reason", reason)
    .addNode("tools", tools)
    .addNode("approve", approve)
    .addNode("commit", commit)
    .addNode("reject", reject)
    .addNode("revise", revise)
    .addEdge(START, "reason")
    .addConditionalEdges("reason", afterReason, ["tools", END])
    .addConditionalEdges("tools", afterTools, ["approve", "tools", "reason"])
    .addConditionalEdges("approve", afterApproval, ["commit", "reject", "revise", END])
    .addConditionalEdges("commit", afterAnswer, ["tools", "reason"])
    .addConditionalEdges("reject", afterAnswer, ["tools", "reason"])
    .addConditionalEdges("revise", afterAnswer, ["tools", "reason"])
    .compile({ checkpointer: dependencies.checkpointer });
}

type StateValues = {
  messages?: BaseMessage[];
  outcome?: AgentOutcome | null;
  gate?: Gate | null;
};

type CompiledGraph = ReturnType<typeof createAgentGraph>;
type GraphInput = Parameters<CompiledGraph["stream"]>[0];
type GraphConfig = NonNullable<Parameters<CompiledGraph["stream"]>[1]>;

function configOf(dependencies: AgentGraphDependencies): GraphConfig {
  return {
    configurable: { thread_id: dependencies.run.conversationId },
    recursionLimit: dependencies.recursionLimit ?? 12,
  };
}

/**
 * Streams one graph step-set: a new turn, or a resume after an approval. Text
 * and reasoning paint the reply; the outcome comes from the checkpoint, so a
 * parked graph is a status and not a thrown error.
 */
async function streamGraph(
  dependencies: AgentGraphDependencies,
  graph: CompiledGraph,
  input: GraphInput,
): Promise<AgentOutcome> {
  const config = configOf(dependencies);
  const stream = await graph.stream(input, {
    ...config,
    signal: dependencies.signal,
    streamMode: "messages",
  } as GraphConfig);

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
      const [message] = chunk as unknown as [BaseMessageChunk | undefined, unknown];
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
  const values = snapshot.values as StateValues;

  // A suspended graph keeps the parked call in state: that is the run waiting
  // for its person, not a failure to answer.
  if (values.gate !== null && values.gate !== undefined) return { status: "awaiting_approval" };

  return values.outcome ?? { status: "idle" };
}

/** The person's text is the turn's only input; the transcript is the checkpoint. */
export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);
  const config = configOf(dependencies);

  // Repair cancelled tool calls before the turn starts, so the provider sees
  // them in the correct order and reloaded history shows the cancelled results.
  const priorSnapshot = await graph.getState(config);
  const currentMessages = (priorSnapshot.values as StateValues).messages ?? [];
  const repairs = cancelledToolResults(currentMessages);
  if (repairs.length > 0) {
    await graph.updateState(config, { messages: repairs });
  }

  return streamGraph(dependencies, graph, {
    messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })],
    outcome: null,
    pending: [],
    gate: null,
    decision: null,
    revisions: 0,
  });
}

/** Resumes the step the interrupt suspended, with the person's answer. */
export async function resumeAgentTurn(
  dependencies: AgentGraphDependencies,
  decision: ResumeDecision,
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);

  return streamGraph(
    dependencies,
    graph,
    new Command({ resume: decision }) as unknown as GraphInput,
  );
}

export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState(configOf(dependencies));

  return (snapshot.values as StateValues).messages ?? [];
}
