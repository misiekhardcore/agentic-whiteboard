import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type {
  HandleLLMNewTokenCallbackFields,
  NewTokenIndices,
} from "@langchain/core/callbacks/base";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { ensureConfig, mergeConfigs } from "@langchain/core/runnables";
import type { RunnableConfig } from "@langchain/core/runnables";
import type {
  BaseCheckpointSaver,
  LangGraphRunnableConfig,
  StateSnapshot,
} from "@langchain/langgraph";
import {
  Command,
  END,
  Send,
  START,
  StateGraph,
  interrupt,
  isGraphInterrupt,
} from "@langchain/langgraph";
import { isRecord } from "@v2/contracts";
import type { Outcome, Plan, Refusal, Result } from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import { createAgentNodes, toolCallsOf } from "./agents";
import type { ModelInvoker } from "./agents";
import { declineMessage } from "./approvals";
import { cancelledToolResults } from "./messages";
import {
  RATE_LIMIT_FALLBACK_MS,
  RATE_LIMIT_MAX_WAIT_MS,
  limitKindOf,
  messageChain,
  pauseFor,
  rateLimitDelayMs,
} from "./model-limits";
import {
  type ModelCallResult,
  type ModelFailure,
  failureCall,
  failureOf,
  sanitizeErrorReason,
  successCall,
  usageOf,
} from "./model-usage";
import { UPDATE_PLAN_TOOL, parsePlan } from "./plan";
import { reasoningTextOf } from "./reasoning";
import { AgentState, isAgentOutcome } from "./state";
import type { AgentOutcome, AuthorityCheck } from "./state";
import type { AgentRunContext, ToolCatalog, ToolResult } from "./tools";
import { toAgentUiStream } from "./ui-stream";

export { DASHBOARD_PROMPT, SYSTEM_PROMPT } from "./agents";
export { limitKindOf, rateLimitDelayMs } from "./model-limits";
export type { ProviderLimit } from "./model-limits";
export type { AgentOutcome, AuthorityCheck, AuthorityVerdict } from "./state";

export type Usage = { inputTokens: number; outputTokens: number };

export type ResumeAnswer = {
  toolCallId: string;
  decision: "approve" | "reject" | "revise";
  note?: string | null;
};

export type AgentGraphDependencies = {
  model: BaseChatModel;
  catalog: ToolCatalog;
  authority: AuthorityCheck;
  checkpointer: BaseCheckpointSaver;
  run: AgentRunContext;
  onUsage?: (usage: Usage) => void;
  redactions?: readonly string[];
  onModelCall?: (call: ModelCallResult) => void;
  onModelFailure?: (reason: string) => void | Promise<void>;
  now?: () => Date;
  signal?: AbortSignal;
  approverUserId?: string | null;
  pause?: (ms: number, signal?: AbortSignal) => Promise<void>;
  rateLimitWaits?: number;
};

export const RATE_LIMIT_WAITS = 3;

export const GRAPH_RECURSION_LIMIT = 1_000;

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

function refused(error: string, code: Refusal["code"] = "forbidden"): Result {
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
    artifact: result.output,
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
    if (!isRecord(current)) return null;

    if (isAgentOutcome(current.outcome)) return current.outcome;

    current = current.cause;
  }

  return null;
}

function pendingOf(snapshot: StateSnapshot): ToolApproval[] {
  const pending: ToolApproval[] = [];

  for (const task of snapshot.tasks ?? []) {
    for (const interrupt of task.interrupts ?? []) {
      const value = interrupt.value as ToolApproval["value"] | undefined;
      if (value?.type === "tool_approval") pending.push({ id: interrupt.id ?? "", value });
    }
  }

  return pending;
}

function configOf(dependencies: AgentGraphDependencies): LangGraphRunnableConfig {
  return {
    recursionLimit: GRAPH_RECURSION_LIMIT,
    configurable: { thread_id: dependencies.run.conversationId },
  };
}

class VisibleOutput extends BaseCallbackHandler {
  name = "VisibleOutput";
  spoke = false;

  override handleLLMNewToken(
    token: string,
    _idx: NewTokenIndices,
    _runId: string,
    _parentRunId?: string,
    _tags?: string[],
    fields?: HandleLLMNewTokenCallbackFields,
  ): void {
    const chunk = fields?.chunk;
    const message = chunk !== undefined && "message" in chunk ? chunk.message : undefined;

    if (message !== undefined) {
      if (message.text.length > 0 || reasoningTextOf(message).length > 0) this.spoke = true;
      return;
    }

    if (token.length > 0) this.spoke = true;
  }
}

export function createAgentGraph(
  dependencies: AgentGraphDependencies,
  onToolOutput?: (toolCallId: string, output: unknown) => void,
) {
  const { model, catalog, authority, run, signal } = dependencies;
  const definitions = catalog.definitions();
  const redactions = dependencies.redactions ?? [];
  const clock = dependencies.now ?? (() => new Date());

  async function callWithRetry<T>(
    attempt: (
      callbacks: RunnableConfig["callbacks"],
    ) => Promise<{ message: BaseMessage; value: T }>,
  ): Promise<{ message: BaseMessage; value: T }> {
    const pause = dependencies.pause ?? pauseFor;
    const waits = dependencies.rateLimitWaits ?? RATE_LIMIT_WAITS;

    let waited = 0;
    const attempts = waits + 1;

    for (let attemptNumber = 1; attemptNumber <= attempts; attemptNumber += 1) {
      const visible = new VisibleOutput();
      const callbacks = mergeConfigs(ensureConfig<RunnableConfig>({}), {
        callbacks: [visible],
      }).callbacks;
      const started = clock().getTime();
      try {
        const result = await attempt(callbacks);
        const usage = usageOf(result.message);
        if (usage !== null) {
          dependencies.onUsage?.({
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
          });
        }
        dependencies.onModelCall?.(successCall(usage, clock().getTime() - started));
        return result;
      } catch (error) {
        const latencyMs = clock().getTime() - started;
        const failure = failureOf(error);

        if (failure?.status === "auth_error") {
          dependencies.onModelCall?.(failureCall(failure, error, redactions, latencyMs));
          await dependencies.onModelFailure?.("model-unauthorized");
          throw new RunEnded({ status: "failed", reason: "model-unauthorized" });
        }

        if (visible.spoke) {
          if (failure !== null) {
            dependencies.onModelCall?.(failureCall(failure, error, redactions, latencyMs));
            await dependencies.onModelFailure?.(failure.reason);
          }
          throw error;
        }

        const limit = limitKindOf(error);
        if (limit === null) throw error;

        const reason = sanitizeErrorReason(error, redactions);
        console.error("[agent] the model refused the call", limit, reason);

        if (limit === "size") {
          throw new RunEnded({ status: "failed", reason: "conversation-too-long" });
        }

        const rateFailure: ModelFailure = {
          status: "rate_limited",
          reason: "model-rate-limited",
        };
        dependencies.onModelCall?.(failureCall(rateFailure, error, redactions, latencyMs));

        const wait = rateLimitDelayMs(error) ?? RATE_LIMIT_FALLBACK_MS;

        if (waited >= waits || wait > RATE_LIMIT_MAX_WAIT_MS) {
          await dependencies.onModelFailure?.("model-rate-limited");
          throw new RunEnded({ status: "failed", reason: "model-rate-limited" });
        }

        waited += 1;
        console.error("[agent] waiting out the model's window", wait);
        await pause(wait, signal);
      }
    }

    throw new RunEnded({ status: "failed", reason: "model-rate-limited" });
  }

  async function ask(
    bound: ModelInvoker,
    system: string,
    history: readonly BaseMessage[],
  ): Promise<BaseMessage> {
    const messages = [new SystemMessage(system), ...history];
    const result = await callWithRetry(async (callbacks) => {
      const message = await bound.invoke(messages, { signal, callbacks });
      return { message, value: message };
    });
    return result.message;
  }

  const { reason } = createAgentNodes({
    model,
    definitions,
    authority,
    workspaceId: run.workspaceId,
    ask,
  });

  const unavailable = (error: unknown): ToolResult => ({
    ok: false,
    output: refused(error instanceof Error ? error.message : "The tool failed.", "unavailable"),
  });

  const attempt = async (run: () => Promise<ToolResult>): Promise<ToolResult> => {
    try {
      return await run();
    } catch (error) {
      return unavailable(error);
    }
  };

  const finish = (call: { id: string; name: string }, result: ToolResult) => {
    onToolOutput?.(call.id, result.output);
    return { messages: [toolResult(call, result)] };
  };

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

    const target = { id: toolCallId, name: call.name };

    if (call.name === UPDATE_PLAN_TOOL) {
      const parsed = parsePlan(call.args);
      const result: ToolResult = parsed.ok
        ? { ok: true, output: { ok: true, ...parsed.plan } }
        : { ok: false, output: refused(parsed.error, "invalid-input") };
      return parsed.ok ? { ...finish(target, result), plan: parsed.plan } : finish(target, result);
    }

    let prepared: Awaited<ReturnType<ToolCatalog["prepare"]>>;
    try {
      prepared = await catalog.prepare({ id: toolCallId, name: call.name, args: call.args }, run);
    } catch (error) {
      return finish(target, unavailable(error));
    }

    if (prepared.kind === "refused") return finish(target, prepared.result);

    const pc = prepared.prepared;

    if (pc.approval === null) {
      return finish(target, await attempt(() => catalog.execute(pc, run)));
    }

    const value = {
      type: "tool_approval" as const,
      tool_call_id: toolCallId,
      name: pc.name,
      args: pc.args,
      description: pc.description,
    };

    const decision: { type: string; note?: string | null } | undefined = interrupt(value);

    if (decision?.type === "approve") {
      const verdict = await authority.check();
      if (!verdict.ok) {
        return {
          messages: [],
          outcome: { status: verdict.status, reason: verdict.reason },
        };
      }

      const approverUserId = dependencies.approverUserId ?? run.userId;
      return finish(
        target,
        await attempt(() => catalog.commit({ prepared: pc, approverUserId, run })),
      );
    }

    const message = declineMessage({
      description: pc.description,
      decision: decision?.type === "revise" ? "revise" : "reject",
      note: decision?.note ?? null,
    });
    const declined: Refusal = { ok: false, code: "forbidden", error: message };
    onToolOutput?.(toolCallId, declined);
    return {
      messages: [
        new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: message,
          artifact: declined,
          status: "error",
        }),
      ],
    };
  }

  function routeReason(state: typeof AgentState.State) {
    if (state.outcome !== null) return END;
    const last = state.messages.at(-1);
    const calls = toolCallsOf(last);
    if (calls.length === 0) return END;
    return calls.map((call) => new Send("tools", { call }));
  }

  function routeTools(state: typeof AgentState.State) {
    return state.outcome !== null ? END : "reason";
  }

  return new StateGraph(AgentState)
    .addNode("reason", reason)
    .addNode("tools", tools)
    .addEdge(START, "reason")
    .addConditionalEdges("reason", routeReason)
    .addConditionalEdges("tools", routeTools)
    .compile({ checkpointer: dependencies.checkpointer });
}

export type AgentTurnSettled = Outcome<{ outcome: AgentOutcome }, { error: unknown }>;

export type AgentTurn = {
  stream: ReadableStream<UIMessageChunk>;
  result: Promise<AgentTurnSettled>;
};

type TurnState = {
  messages?: BaseMessage[];
  outcome?: AgentOutcome | null;
  plan?: Plan | null;
  __interrupt__?: unknown;
};

type AgentGraph = ReturnType<typeof createAgentGraph>;

function turnState(snapshot: { values: TurnState }): TurnState {
  return snapshot.values;
}

function outcomeOf(state: TurnState | undefined): AgentOutcome {
  if (state?.__interrupt__ !== undefined) return { status: "awaiting_approval" };
  return state?.outcome ?? { status: "idle" };
}

function failedTurn(dependencies: AgentGraphDependencies, error: unknown): AgentTurnSettled {
  if (isGraphInterrupt(error)) return { ok: true, outcome: { status: "awaiting_approval" } };

  try {
    return { ok: true, outcome: endingOrThrow(dependencies, error) };
  } catch (unhandled) {
    return { ok: false, error: unhandled };
  }
}

async function prepareTurn(
  graph: AgentGraph,
  config: LangGraphRunnableConfig,
  dependencies: AgentGraphDependencies,
  text: string,
  options: { retry?: boolean },
): Promise<{ input: Parameters<AgentGraph["invoke"]>[0] }> {
  const prior = await graph.getState(config);
  const priorMessages = turnState(prior).messages ?? [];
  const repairs = cancelledToolResults(priorMessages);
  if (repairs.length > 0) {
    await graph.updateState(config, { messages: repairs });
  }

  const last = priorMessages.at(-1);
  const reusesStoredPrompt =
    options.retry === true &&
    last !== undefined &&
    HumanMessage.isInstance(last) &&
    last.id === dependencies.run.messageId;
  const resetPlan = {
    plan: null,
  };
  const input = reusesStoredPrompt
    ? { outcome: null, ...resetPlan }
    : {
        messages: [new HumanMessage({ id: dependencies.run.messageId, content: text })],
        outcome: null,
        ...resetPlan,
      };

  return { input };
}

async function invokeTurn(
  dependencies: AgentGraphDependencies,
  graph: AgentGraph,
  config: LangGraphRunnableConfig,
  input: Parameters<AgentGraph["invoke"]>[0],
): Promise<AgentOutcome> {
  try {
    const state = await graph.invoke(input, { ...config, signal: dependencies.signal });
    return outcomeOf(state);
  } catch (error) {
    if (isGraphInterrupt(error)) return { status: "awaiting_approval" };
    return endingOrThrow(dependencies, error);
  }
}

export async function streamAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
  options: { retry?: boolean } = {},
): Promise<AgentTurn> {
  const toolOutputs = new Map<string, unknown>();
  const graph = createAgentGraph(dependencies, (toolCallId, output) => {
    toolOutputs.set(toolCallId, output);
  });
  const config = configOf(dependencies);
  const { input } = await prepareTurn(graph, config, dependencies, text, options);

  let settle!: (settled: AgentTurnSettled) => void;
  const result = new Promise<AgentTurnSettled>((resolve) => {
    settle = resolve;
  });
  let done = false;
  const finish = (settled: AgentTurnSettled) => {
    if (done) return;
    done = true;
    settle(settled);
  };

  let stream: AsyncIterable<unknown>;
  try {
    stream = await graph.stream(input, {
      ...config,
      streamMode: ["values", "messages"],
      signal: dependencies.signal,
    });
  } catch (error) {
    finish(failedTurn(dependencies, error));
    return {
      stream: new ReadableStream<UIMessageChunk>({
        start(controller) {
          controller.close();
        },
      }),
      result,
    };
  }

  const events = (async function* (): AsyncGenerator<unknown> {
    try {
      for await (const event of stream) yield event;
    } catch (error) {
      finish(failedTurn(dependencies, error));
    }
  })();

  const ui = toAgentUiStream<TurnState>(events, {
    toolOutputs,
    onFinish: (state) => {
      finish({ ok: true, outcome: outcomeOf(state) });
    },
    onError: (error) => {
      finish(failedTurn(dependencies, error));
    },
  });

  return { stream: ui, result };
}

export async function runAgentTurn(
  dependencies: AgentGraphDependencies,
  text: string,
  options: { retry?: boolean } = {},
): Promise<AgentOutcome> {
  const graph = createAgentGraph(dependencies);
  const config = configOf(dependencies);
  const { input } = await prepareTurn(graph, config, dependencies, text, options);
  return invokeTurn(dependencies, graph, config, input);
}

export async function resumeAgentTurn(
  dependencies: AgentGraphDependencies,
  answer: ResumeAnswer,
): Promise<AgentOutcome> {
  const graph = createAgentGraph({
    ...dependencies,
    approverUserId: dependencies.run.userId,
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
      : { type: answer.decision, note: answer.note ?? null };

  return invokeTurn(dependencies, graph, config, new Command({ resume: { [target.id]: payload } }));
}

export type ThreadState = {
  messages: BaseMessage[];
  plan: Plan | null;
};

export async function readThreadState(dependencies: AgentGraphDependencies): Promise<ThreadState> {
  const graph = createAgentGraph(dependencies);
  const snapshot = await graph.getState(configOf(dependencies));
  const state = turnState(snapshot);

  return { messages: state.messages ?? [], plan: state.plan ?? null };
}

export async function readPlanState(dependencies: AgentGraphDependencies): Promise<Plan | null> {
  return (await readThreadState(dependencies)).plan;
}

export async function readCheckpoint(dependencies: AgentGraphDependencies): Promise<BaseMessage[]> {
  return (await readThreadState(dependencies)).messages;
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
