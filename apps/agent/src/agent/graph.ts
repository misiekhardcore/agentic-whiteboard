import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  HumanMessage,
  SystemMessage,
  ToolMessage,
  isAIMessageChunk,
} from "@langchain/core/messages";
import type { BaseMessage, BaseMessageChunk } from "@langchain/core/messages";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { Command } from "@langchain/langgraph";
import { agentCapabilities } from "@v2/capabilities";
import type { AgentRunStatus, ApprovalCard, Refusal, Result } from "@v2/contracts";
import type { UIMessageChunk } from "ai";
import { createAgent, humanInTheLoopMiddleware, tool } from "langchain";
import type { InterruptOnConfig } from "langchain";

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
export type ResumeAnswer = {
  /** The parked call this answers; the interrupt is found by it. */
  toolCallId: string;
  decision: "approve" | "reject" | "revise";
  /** What the model reads on a decline: this product's review wording. */
  message?: string;
  decidedByUserId: string;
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

/** A capability the registry projects as a tool, narrowed to that projection. */
type ProjectedCapability = (typeof agentCapabilities)[number] & {
  tool: { kind: "tool"; runSupplies?: readonly string[] };
  approval?: unknown;
  approvalCard?: (
    context: never,
    input: Record<string, unknown>,
    resource: unknown,
  ) => ApprovalCard;
};

const projected = agentCapabilities.filter(
  (capability): capability is ProjectedCapability => capability.tool?.kind === "tool",
);

/** Every capability the registry says waits for a person. */
export const gatedCapabilities = projected.filter(
  (capability) => capability.approval !== undefined,
);

/** The names the interrupt holds, so the executor can tell a write from a read. */
const gatedNames = new Set(gatedCapabilities.map((capability) => capability.name));

/**
 * The interrupt a `"per_call"` approval raises, as LangGraph stores it. Keys are
 * snake_case because the middleware builds them for both languages.
 */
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

type Snapshot = {
  values?: { messages?: BaseMessage[] };
  next?: string[];
  tasks?: { id: string; name: string; interrupts?: ToolApproval[] }[];
};

/** The agent as this module uses it: the graph surface shared by both paths. */
type AgentGraph = {
  stream(input: unknown, config: unknown): Promise<AsyncIterable<unknown>>;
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

/**
 * LangGraph streams the model call, so a provider answers with a chunk
 * aggregate whose counts sit in `response_metadata`; a non-streaming call puts
 * the same numbers in `usage_metadata`. Both are read here, or the run row's
 * token usage stays zero for any provider that streams.
 */
function usageOf(message: BaseMessage): Usage | null {
  // A streamed aggregate and a whole message carry the same field; the chunk is
  // not an `AIMessage`, so the type guard would miss the streaming case.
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

function toolResult(call: { id: string; name: string }, result: ToolResult): ToolMessage {
  return new ToolMessage({
    tool_call_id: call.id,
    name: call.name,
    content: JSON.stringify(modelFacing(result.output)),
    status: result.ok ? "success" : "error",
  });
}

/** The run ended for a reason the graph should report, not throw. */
class RunEnded extends Error {
  constructor(readonly outcome: AgentOutcome) {
    super(outcome.reason ?? outcome.status);
    this.name = "RunEnded";
  }
}

/** A run ending a middleware asked for, or the original error. */
function endingOrThrow(dependencies: AgentGraphDependencies, error: unknown): AgentOutcome | never {
  const ended = endingIn(error);
  if (ended !== null) return ended;

  if (/recursion/i.test(messageChain(error))) {
    return { status: "failed", reason: "step-budget-exhausted" };
  }

  throw error;
}

/** The run ending a middleware asked for, if this error carries one. */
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

/** Every pending approval the checkpoint holds, oldest task first. */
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

/**
 * The policy is the registry. One `interruptOn` entry per capability that
 * declares an approval, and the card comes from the capability's own
 * `approvalCard` read through `prepare`, so a capability added with an approval
 * cannot ship ungated and no card is written by the model.
 *
 * `when` runs again on resume, so it answers from the capability alone.
 */
function interruptOnFor(dependencies: AgentGraphDependencies) {
  const { catalog, run } = dependencies;

  return Object.fromEntries(
    gatedCapabilities.map((capability) => [
      capability.name,
      {
        allowedDecisions: ["approve", "reject", "edit"],
        when: () => true,
        description: async (toolCall: { id?: string; args: Record<string, unknown> }) => {
          const prepared = await catalog.prepare(
            { id: toolCall.id ?? "", name: capability.name, args: toolCall.args },
            run,
          );

          if (prepared.kind !== "ready" || prepared.prepared.card === null) {
            return `${capability.name} waits for your approval.`;
          }

          const { title, target, consequence } = prepared.prepared.card;
          return `${title} — ${target}. ${consequence}`;
        },
      },
    ]),
  ) as Record<string, InterruptOnConfig>;
}

/**
 * Behind the approval, the call runs through the same catalogue a person's click
 * does. A gated capability has no ordinary path: the durable row is the door, so
 * a resume that never recorded an approval changes nothing even if the
 * checkpoint says the person answered.
 */
async function executeCall(
  dependencies: AgentGraphDependencies,
  call: ToolCall,
): Promise<ToolResult> {
  const { catalog, approvals, run } = dependencies;

  let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
  try {
    prepared = await catalog.prepare(call, run);
  } catch (error) {
    return {
      ok: false,
      output: refused(error instanceof Error ? error.message : "The tool failed.", "unavailable"),
    };
  }

  if (prepared.kind === "refused") return prepared.result;

  if (prepared.prepared.approval === null) return catalog.execute(prepared.prepared, run);

  const approval = await approvals.forCall(run.runId, call.id);
  if (approval === null) {
    return {
      ok: false,
      output: refused("The approval for this change is no longer on record. Nothing was changed."),
    };
  }

  return catalog.commit({ approval, run });
}

/**
 * The agent, built from the registry. `createAgent` owns the model loop; the
 * three middlewares are the whole of this service's policy:
 *
 * - authority, so a person who left the account stops the next call;
 * - the registry's approval policy, in `"per_call"` mode;
 * - the executor, which is the only place a capability runs.
 *
 * The approval check is a middleware *after* the interrupt, so the review
 * happens before anything touches a room, and the approver is read from the
 * resume rather than from the checkpoint.
 */
function buildAgent(dependencies: AgentGraphDependencies, approverUserId: string | null) {
  const { catalog } = dependencies;

  // The model's view is bounded; the checkpoint keeps every message. This runs
  // before the approval middleware because it must not change anything on resume.
  const budget = {
    name: "MessageBudgetMiddleware",
    wrapModelCall: async (
      request: { messages?: BaseMessage[] },
      handler: (request: unknown) => Promise<BaseMessage>,
    ) => handler({ ...request, messages: trimMessages(request.messages ?? []) }),
  };

  const authority = {
    name: "AuthorityMiddleware",
    wrapModelCall: async (
      request: unknown,
      handler: (request: unknown) => Promise<BaseMessage>,
    ) => {
      const verdict = await dependencies.authority.check();
      if (!verdict.ok) throw new RunEnded({ status: verdict.status, reason: verdict.reason });
      return handler(request);
    },
    wrapToolCall: async (request: unknown, handler: (request: unknown) => Promise<unknown>) => {
      const verdict = await dependencies.authority.check();
      if (!verdict.ok) throw new RunEnded({ status: verdict.status, reason: verdict.reason });
      return handler(request);
    },
  };

  const executor = {
    name: "CapabilityExecutorMiddleware",
    wrapToolCall: async (request: {
      toolCall: { id?: string; name: string; args: Record<string, unknown> };
    }) => {
      const call: ToolCall = {
        id: request.toolCall.id ?? "",
        name: request.toolCall.name,
        args: request.toolCall.args,
      };

      dependencies.emit?.({
        type: "tool-input-available",
        toolCallId: call.id,
        toolName: call.name,
        input: call.args,
      });

      const result =
        approverUserId !== null && gatedNames.has(call.name)
          ? await executeApprovedCall(dependencies, call, approverUserId)
          : await executeCall(dependencies, call);

      dependencies.emit?.({
        type: "tool-output-available",
        toolCallId: call.id,
        output: result.output,
      });

      return toolResult({ id: call.id, name: call.name }, result);
    },
  };

  // The tool bodies are never called: the executor above returns the result
  // before the chain reaches them. They exist so the model is bound the
  // capability's own schema, which is also what the middleware validates an
  // edited call against.
  const tools = catalog.definitions().map((definition) =>
    tool(
      () => {
        throw new Error(`${definition.name} must run through the agent's executor`);
      },
      {
        name: definition.name,
        description: definition.description,
        schema: definition.parameters as never,
      },
    ),
  );

  return createAgent({
    model: dependencies.model,
    tools,
    systemPrompt: new SystemMessage(SYSTEM_PROMPT),
    middleware: [
      budget,
      authority,
      humanInTheLoopMiddleware({
        interruptMode: "per_call",
        interruptOn: interruptOnFor(dependencies),
      }),
      executor,
    ] as never,
    checkpointer: dependencies.checkpointer,
  }) as unknown as AgentGraph;
}

/**
 * A resumed call is re-authorized with the person who answered it: the approval
 * lends no authority of its own, so the catalogue's `commit` reads the row again
 * and runs the capability as them.
 */
async function executeApprovedCall(
  dependencies: AgentGraphDependencies,
  call: ToolCall,
  approverUserId: string,
): Promise<ToolResult> {
  const approval = await dependencies.approvals.forCall(dependencies.run.runId, call.id);

  if (approval === null) {
    return {
      ok: false,
      output: refused("The approval for this change is no longer on record. Nothing was changed."),
    };
  }

  if (approval.decidedByUserId !== null && approval.decidedByUserId !== approverUserId) {
    return {
      ok: false,
      output: refused("Only the person this card was shown to can answer it."),
    };
  }

  return dependencies.catalog.commit({ approval, run: dependencies.run });
}

/**
 * Writes the row each suspended call needs to be shown, answered and expired.
 * The interrupt is the source of truth; the row is its projection, written once
 * per parked call, so a reload, a second process and the 24-hour expiry all read
 * the same thing the resume will.
 */
async function projectPending(
  dependencies: AgentGraphDependencies,
  interrupts: ToolApproval[],
): Promise<void> {
  for (const interrupt of interrupts) {
    const call: ToolCall = {
      id: interrupt.value.tool_call_id,
      name: interrupt.value.name,
      args: interrupt.value.args,
    };
    const prepared = await dependencies.catalog.prepare(call, dependencies.run);

    if (
      prepared.kind !== "ready" ||
      prepared.prepared.approval === null ||
      prepared.prepared.card === null
    ) {
      continue;
    }

    await dependencies.approvals.park({
      run: dependencies.run,
      toolCallId: call.id,
      capability: prepared.prepared.name,
      approval: prepared.prepared.approval,
      args: prepared.prepared.args,
      card: prepared.prepared.card,
    });
  }
}

/**
 * Streams one step-set: a new turn, or a resume after an approval. Text and
 * reasoning paint the reply; the outcome comes from the checkpoint, so a parked
 * run is a status and not a thrown error.
 */
async function streamAgent(
  dependencies: AgentGraphDependencies,
  agent: AgentGraph,
  input: unknown,
): Promise<AgentOutcome> {
  const config = configOf(dependencies);
  let stream: AsyncIterable<unknown>;

  try {
    stream = await agent.stream(input, {
      ...config,
      signal: dependencies.signal,
      streamMode: "messages",
    });
  } catch (error) {
    // A hook can refuse the very first step, before there is a stream to drain.
    return endingOrThrow(dependencies, error);
  }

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

      const usage = usageOf(message);
      if (usage !== null) dependencies.onUsage?.(usage);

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
    // The middleware chain wraps what a hook throws, so the run's own ending is
    // found by walking the causes rather than by one `instanceof`.
    const ended = endingIn(error);
    if (ended !== null) return ended;

    // Catch the recursion limit error and record step-budget-exhausted.
    if (/recursion/i.test(messageChain(error))) {
      endReasoning();
      if (textId !== null) dependencies.emit?.({ type: "text-end", id: textId });
      return { status: "failed", reason: "step-budget-exhausted" };
    }
    throw error;
  }

  endReasoning();
  if (textId !== null) dependencies.emit?.({ type: "text-end", id: textId });

  const snapshot = await agent.getState(config);
  const pending = pendingOf(snapshot);

  // A suspended graph holds the calls waiting for a person: that is the run
  // waiting, not a failure to answer.
  if (pending.length > 0) {
    await projectPending(dependencies, pending);
    return { status: "awaiting_approval" };
  }

  return { status: "idle" };
}

/** The person's text is the turn's only input; the transcript is the checkpoint. */
export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
): Promise<AgentOutcome> {
  const agent = buildAgent(dependencies, null);
  const config = configOf(dependencies);

  // Repair cancelled tool calls before the turn starts, so the provider sees
  // them in the correct order and reloaded history shows the cancelled results.
  const prior = await agent.getState(config);
  const repairs = cancelledToolResults(prior.values?.messages ?? []);
  if (repairs.length > 0) {
    await agent.updateState(config, { messages: repairs });
  }

  return streamAgent(dependencies, agent, {
    messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })],
  });
}

/**
 * Answers the parked call and resumes the checkpoint it suspended. The answer is
 * keyed by interrupt id, which the checkpoint holds, so no separate registry of
 * suspensions is needed; the person's decision is what the middleware reads.
 */
export async function resumeAgentTurn(
  dependencies: AgentGraphDependencies,
  answer: ResumeAnswer,
): Promise<AgentOutcome> {
  const agent = buildAgent(dependencies, answer.decidedByUserId);
  const config = configOf(dependencies);
  const snapshot = await agent.getState(config);
  const target = pendingOf(snapshot).find(
    (interrupt) => interrupt.value.tool_call_id === answer.toolCallId,
  );

  // Nothing is suspended for this call any more: a second answer, or an answer
  // whose run moved on, has nothing to resume and changes nothing.
  if (target === undefined) return { status: "idle" };

  const payload =
    answer.decision === "approve"
      ? { type: "approve" as const }
      : { type: "reject" as const, message: answer.message ?? "" };

  return streamAgent(dependencies, agent, new Command({ resume: { [target.id]: payload } }));
}

export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  const agent = buildAgent(dependencies, null);
  const snapshot = await agent.getState(configOf(dependencies));

  return snapshot.values?.messages ?? [];
}
