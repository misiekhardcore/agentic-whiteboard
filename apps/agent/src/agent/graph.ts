import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  AIMessage,
  HumanMessage,
  isAIMessage,
  isHumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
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
import { AGENT_ANSWERS, capabilities } from "@v2/capabilities";
import type { AgentRunStatus, Refusal, Result } from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import { declineMessage } from "./approvals";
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
  note?: string | null;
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

export const SPECIALISTS = ["workspace", "content"] as const;
export type Specialist = (typeof SPECIALISTS)[number];

export const ACCOUNT_CAPABILITIES = [
  "billing.read",
  "billing.checkout",
  "billing.portal",
  "organization.read",
  "organization.create",
  "member.invite",
  "member.remove",
  "member.changeRole",
] as const;
export type AccountCapability = (typeof ACCOUNT_CAPABILITIES)[number];

type Classification = { intent: Specialist } | { intent: "account"; capability: AccountCapability };

const SPECIALIST_TOOLS: Record<Specialist, readonly string[]> = {
  workspace: ["workspace.list", "workspace.createFromPlan"],
  content: ["workspace.list"],
};

const ACCOUNT_MENU = ACCOUNT_CAPABILITIES.map((name) => {
  const capability = capabilities.find((one) => one.name === name);
  return `${name} (${capability?.description ?? ""})`;
}).join("; ");

const CLASSIFIER_PROMPT = [
  "Classify the person's newest request for the workspace product's agent.",
  'Answer with JSON and nothing else: {"intent":"workspace"} when the person',
  "describes a project or workspace to set up with a name, a stage or an",
  "outline, or asks about the workspaces that already exist, the board or a",
  'workspace\'s metadata; {"intent":"content"} when it is about a document or',
  'a canvas; and {"intent":"account","capability":C} when it is about billing,',
  "the team or its members, the person's profile or preferences, or",
  `credentials. C is one of: ${ACCOUNT_MENU}.`,
  "A change to a subscription that already exists — upgrade, downgrade or",
  "cancel — is billing.portal; billing.checkout starts one that does not exist",
  "yet.",
].join(" ");

const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  outcome: Annotation<AgentOutcome | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  specialist: Annotation<Specialist | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  answer: Annotation<AccountCapability | null>({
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

const DASHBOARD_PROMPT = [
  SYSTEM_PROMPT,
  "This conversation is on the dashboard and no workspace is open.",
  "The board is the account's workspaces grouped by stage; it never holds a",
  "document's headings. Call `workspace.list` before answering any question",
  "about the person's workspaces or the board, even when the transcript",
  "already mentions one, and answer only with the rows it returns. Call",
  "`workspace.createFromPlan` when the person describes a project to set up.",
  "Never describe a document's contents.",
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

function newestRequest(messages: readonly BaseMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && isHumanMessage(message)) {
      return typeof message.content === "string" ? message.content : "";
    }
  }

  return "";
}

function answerObjectIn(text: string): { intent?: unknown; capability?: unknown } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(text.slice(start, end + 1)) as { intent?: unknown; capability?: unknown };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

export function parseClassification(text: string): Classification {
  const parsed = answerObjectIn(text);
  const intent = parsed?.intent;

  if (intent === "account") {
    const capability = parsed?.capability;

    if (
      typeof capability === "string" &&
      (ACCOUNT_CAPABILITIES as readonly string[]).includes(capability)
    ) {
      return { intent: "account", capability: capability as AccountCapability };
    }

    return { intent: "workspace" };
  }

  if (intent === "workspace" || intent === "content") {
    return { intent };
  }

  return { intent: "workspace" };
}

export function createAgentGraph(dependencies: AgentGraphDependencies): AgentGraph {
  const { model, catalog, authority, run, signal } = dependencies;
  const definitions = catalog.definitions();
  const boundModel =
    run.workspaceId !== null && definitions.length > 0 ? model.bindTools!(definitions) : model;
  const newId = dependencies.newId ?? (() => crypto.randomUUID());

  function definitionsFor(state: typeof AgentState.State) {
    if (state.specialist === null) return definitions;
    const allowed = new Set(SPECIALIST_TOOLS[state.specialist]);
    return definitions.filter((definition) => allowed.has(definition.name));
  }

  function allowedFor(specialist: Specialist | null, name: string): boolean {
    if (specialist === null) return true;
    return SPECIALIST_TOOLS[specialist].includes(name);
  }

  async function classify(state: typeof AgentState.State) {
    const verdict = await authority.check();
    if (!verdict.ok) {
      return { outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome };
    }

    const request = newestRequest(state.messages);
    const response = await model.invoke([
      new SystemMessage(CLASSIFIER_PROMPT),
      new HumanMessage({ content: request }),
    ]);

    const usage = usageOf(response);
    if (usage !== null) dependencies.onUsage?.(usage);

    const text = typeof response.content === "string" ? response.content : "";
    const classification = parseClassification(text);

    return classification.intent === "account"
      ? { specialist: null, answer: classification.capability }
      : { specialist: classification.intent, answer: null };
  }

  async function reason(state: typeof AgentState.State) {
    const verdict = await authority.check();
    if (!verdict.ok) {
      return { outcome: { status: verdict.status, reason: verdict.reason } satisfies AgentOutcome };
    }

    if (state.answer !== null) {
      const text = AGENT_ANSWERS[state.answer];
      const id = newId();
      dependencies.emit?.({ type: "text-start", id });
      dependencies.emit?.({ type: "text-delta", id, delta: text });
      dependencies.emit?.({ type: "text-end", id });

      return { messages: [new AIMessage({ content: text })] };
    }
    const tools = definitionsFor(state);
    const bound =
      state.specialist === null ? boundModel : tools.length > 0 ? model.bindTools!(tools) : model;

    const response = await bound.invoke(
      [
        new SystemMessage(run.workspaceId === null ? DASHBOARD_PROMPT : SYSTEM_PROMPT),
        ...trimMessages(state.messages),
      ],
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
    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId: call.id,
      output: result.output,
    });
    return { messages: [toolResult(call, result)] };
  };

  async function tools(payload: {
    call: { id?: string; name: string; args: Record<string, unknown> };
    specialist: Specialist | null;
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

    dependencies.emit?.({
      type: "tool-input-available",
      toolCallId,
      toolName: call.name,
      input: call.args,
    });

    const target = { id: toolCallId, name: call.name };

    if (!allowedFor(payload.specialist, call.name)) {
      return finish(target, {
        ok: false,
        output: refused(
          `${call.name} is not one of this request's tools. Use the tools you were offered, or ask the person to open the workspace it belongs to.`,
        ),
      });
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
      name: call.name,
      args: pc.args,
      description: pc.description,
    };

    const decision: { type: string; note?: string | null } | undefined = interrupt(value);

    if (decision?.type === "approve") {
      const approverUserId = dependencies.approverUserId ?? run.requestedByUserId;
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
    dependencies.emit?.({
      type: "tool-output-available",
      toolCallId,
      output: { ok: false, code: "forbidden", error: message },
    });
    return {
      messages: [
        new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: message,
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
    return calls.map((call) => new Send("tools", { call, specialist: state.specialist }));
  }

  return new StateGraph(AgentState)
    .addNode("classify", classify)
    .addNode("reason", reason)
    .addNode("tools", tools)
    .addConditionalEdges(START, () => (run.workspaceId === null ? "classify" : "reason"))
    .addEdge("classify", "reason")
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
      : { type: answer.decision, note: answer.note ?? null };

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
