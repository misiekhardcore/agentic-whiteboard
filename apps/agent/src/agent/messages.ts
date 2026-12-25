import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { isPlan } from "@v2/contracts";
import type { Plan } from "@v2/contracts";
import { isToolUIPart } from "ai";
import type { UIDataTypes, UIMessage, UIMessagePart, UITools } from "ai";

import { reasoningTextOf } from "./reasoning";

type UiPart = UIMessagePart<UIDataTypes, UITools>;

export function parseToolOutput(content: unknown): unknown {
  if (typeof content !== "string") return content;

  try {
    const parsed: unknown = JSON.parse(content);
    return parsed;
  } catch {
    return content;
  }
}

function errorValueOf(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;

    const parsed = parseToolOutput(value);
    return parsed !== value ? (errorValueOf(parsed) ?? trimmed) : trimmed;
  }

  if (typeof value === "object" && value !== null && "error" in value) {
    const error = value.error;
    return typeof error === "string" && error.trim().length > 0 ? error.trim() : null;
  }

  return null;
}

export function toolErrorText(content: unknown, artifact?: unknown): string {
  return errorValueOf(artifact) ?? errorValueOf(content) ?? "The tool failed.";
}

function toolPart(
  callId: string,
  callName: string,
  input: unknown,
  result: ToolMessage | undefined,
): UiPart {
  const base = {
    type: `tool-${callName}` as const,
    toolCallId: callId,
    toolName: callName,
    input,
  };

  if (result === undefined) {
    return { ...base, state: "input-available" };
  }

  if (result.status === "error") {
    return {
      ...base,
      state: "output-error",
      errorText: toolErrorText(result.content, result.artifact),
    };
  }

  return {
    ...base,
    state: "output-available",
    output: result.artifact !== undefined ? result.artifact : parseToolOutput(result.content),
  };
}

export function toUiMessages(messages: readonly BaseMessage[]): UIMessage[] {
  const results = new Map<string, ToolMessage>();
  for (const message of messages) {
    if (ToolMessage.isInstance(message)) results.set(message.tool_call_id, message);
  }

  const rendered: UIMessage[] = [];
  let generated = 0;
  const nextId = () => `checkpoint-${(generated += 1)}`;

  for (const message of messages) {
    if (HumanMessage.isInstance(message)) {
      rendered.push({
        id: message.id ?? nextId(),
        role: "user",
        parts: [{ type: "text", text: message.text }],
      });
      continue;
    }

    if (!AIMessage.isInstance(message)) continue;

    const planPart: UiPart | null = isPlan(message.additional_kwargs.plan)
      ? { type: "data-plan", data: message.additional_kwargs.plan }
      : null;
    const parts: UiPart[] = [];

    if (planPart !== null) parts.push(planPart);

    const reasoning = reasoningTextOf(message);
    if (reasoning.length > 0) {
      parts.push({ type: "reasoning", text: reasoning, state: "done" });
    }

    for (const call of message.tool_calls ?? []) {
      const callId = call.id ?? "";
      parts.push(toolPart(callId, call.name, call.args, results.get(callId)));
    }

    const text = message.text;
    if (text.length > 0) parts.push({ type: "text", text });
    if (parts.length === 0) continue;

    const previous = rendered.at(-1);
    if (previous !== undefined && previous.role === "assistant") {
      const rest = planPart === null ? parts : parts.slice(1);
      const withoutPlan = previous.parts.filter((part) => part.type !== "data-plan");
      previous.parts =
        planPart === null ? [...previous.parts, ...rest] : [planPart, ...withoutPlan, ...rest];
      continue;
    }

    rendered.push({ id: message.id ?? nextId(), role: "assistant", parts });
  }

  return rendered;
}

export function withAttachedPlan(messages: readonly UIMessage[], plan: Plan | null): UIMessage[] {
  if (plan === null) return [...messages];

  let newestAssistant = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "assistant") {
      newestAssistant = index;
      break;
    }
  }
  if (newestAssistant === -1) return [...messages];

  return messages.map((message, index) =>
    index === newestAssistant && !message.parts.some((part) => part.type === "data-plan")
      ? { ...message, parts: [{ type: "data-plan", data: plan }, ...message.parts] }
      : message,
  );
}

export type PendingApproval = {
  toolCallId: string;
  description: string;
  unavailableReason: string | null;
};

export function withPendingApprovals(
  messages: readonly UIMessage[],
  pending: readonly PendingApproval[],
): UIMessage[] {
  const byCall = new Map(pending.map((approval) => [approval.toolCallId, approval]));

  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) => {
      if (!isToolUIPart(part) || part.state !== "input-available") return part;

      const approval = byCall.get(part.toolCallId);
      if (approval === undefined) return part;

      return {
        ...part,
        state: "approval-requested",
        approval: {
          id: approval.toolCallId,
          descriptor: approval.description,
          ...(approval.unavailableReason === null
            ? {}
            : { unavailableReason: approval.unavailableReason }),
        },
      };
    }),
  }));
}

export type MessageSpan = {
  id: string;
  role: "user" | "assistant";
  start: number;
  end: number;
};

const BRANCHED_KEY = "branched";

export function isCopiedMessage(message: BaseMessage): boolean {
  return message.additional_kwargs?.[BRANCHED_KEY] === true;
}

function rendersParts(message: BaseMessage): boolean {
  if (!AIMessage.isInstance(message)) return false;

  return (
    reasoningTextOf(message).length > 0 ||
    (message.tool_calls ?? []).length > 0 ||
    message.text.length > 0
  );
}

export function messageSpans(messages: readonly BaseMessage[]): MessageSpan[] {
  const spans: MessageSpan[] = [];
  let generated = 0;
  const nextId = () => `checkpoint-${(generated += 1)}`;

  messages.forEach((message, index) => {
    if (HumanMessage.isInstance(message)) {
      spans.push({ id: message.id ?? nextId(), role: "user", start: index, end: index });
      return;
    }

    if (ToolMessage.isInstance(message)) {
      const previous = spans.at(-1);
      if (previous !== undefined && previous.role === "assistant") previous.end = index;
      return;
    }

    if (!rendersParts(message)) return;

    const previous = spans.at(-1);
    if (previous !== undefined && previous.role === "assistant") {
      previous.end = index;
      return;
    }

    spans.push({ id: message.id ?? nextId(), role: "assistant", start: index, end: index });
  });

  return spans;
}

export function messageSpan(
  messages: readonly BaseMessage[],
  messageId: string,
): MessageSpan | null {
  return messageSpans(messages).find((span) => span.id === messageId) ?? null;
}

export function messageTarget(
  messages: readonly BaseMessage[],
  messageId: string,
): { index: number; role: "user" | "assistant"; copied: boolean } | null {
  const span = messageSpan(messages, messageId);
  if (span === null) return null;

  const message = messages[span.start];

  return {
    index: span.start,
    role: span.role,
    copied: message !== undefined && isCopiedMessage(message),
  };
}

export function prefixThrough(
  messages: readonly BaseMessage[],
  messageId: string,
): BaseMessage[] | null {
  const span = messageSpan(messages, messageId);
  if (span === null) return null;

  return messages.slice(0, span.end + 1);
}

function copiedForBranch(message: BaseMessage): BaseMessage {
  if (!HumanMessage.isInstance(message)) return message;

  return new HumanMessage({
    id: message.id,
    content: message.content,
    name: message.name,
    additional_kwargs: { ...message.additional_kwargs, [BRANCHED_KEY]: true },
  });
}

export function branchPrefix(
  messages: readonly BaseMessage[],
  messageId: string,
): BaseMessage[] | null {
  const prefix = prefixThrough(messages, messageId);
  return prefix === null ? null : prefix.map(copiedForBranch);
}

export function lastHumanText(messages: readonly BaseMessage[]): string {
  const human = [...messages].reverse().find((message) => HumanMessage.isInstance(message));
  return human === undefined ? "" : human.text;
}

export function cancelledToolResults(
  messages: readonly BaseMessage[],
  newId: () => string = () => crypto.randomUUID(),
): ToolMessage[] {
  const answered = new Set<string>();
  for (const message of messages) {
    if (ToolMessage.isInstance(message)) answered.add(message.tool_call_id);
  }

  const repairs: ToolMessage[] = [];

  for (const message of messages) {
    if (!AIMessage.isInstance(message)) continue;

    for (const call of message.tool_calls ?? []) {
      if (call.id === undefined || answered.has(call.id)) continue;

      repairs.push(
        new ToolMessage({
          id: newId(),
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify({
            ok: false,
            code: "cancelled",
            error: "The call was cancelled before it produced a result.",
          }),
          status: "error",
        }),
      );
    }
  }

  return repairs;
}
