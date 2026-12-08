import {
  HumanMessage,
  ToolMessage,
  isAIMessage,
  isHumanMessage,
  isToolMessage,
} from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { UIDataTypes, UIMessage, UIMessagePart, UITools } from "ai";

import { reasoningTextOf } from "./reasoning";

type UiPart = UIMessagePart<UIDataTypes, UITools>;

function textOf(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content;

  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

export const CHARS_PER_TOKEN = 3.5;

export const MESSAGE_OVERHEAD = 4;

const TRUNCATED = "…[truncated]";

export const DIGEST_NOTE = "result omitted to save space; call the tool again if you need it";

export type TrimOptions = {
  maxTokens: number;
  keepResults?: number;
  resultTokens?: number;
};

const DEFAULT_KEEP_RESULTS = 2;
const DEFAULT_RESULT_TOKENS = 1_200;

export function estimateTokens(message: BaseMessage): number {
  let characters = textOf(message).length;

  const calls = (message as { tool_calls?: { args?: unknown }[] }).tool_calls ?? [];
  for (const call of calls) characters += JSON.stringify(call.args ?? {}).length;

  characters += reasoningTextOf(message).length;

  return Math.max(1, Math.ceil(characters / CHARS_PER_TOKEN) + MESSAGE_OVERHEAD);
}

function totalTokens(messages: readonly BaseMessage[]): number {
  return messages.reduce((total, message) => total + estimateTokens(message), 0);
}

function resultOk(message: ToolMessage): boolean {
  if (message.status === "error") return false;

  try {
    const parsed = JSON.parse(textOf(message)) as { ok?: unknown } | null;
    return parsed?.ok !== false;
  } catch {
    return true;
  }
}

function withContent(message: ToolMessage, content: string): ToolMessage {
  return new ToolMessage({
    id: message.id,
    tool_call_id: message.tool_call_id,
    name: message.name,
    content,
    status: message.status,
  });
}

function compactResults(
  messages: readonly BaseMessage[],
  keepResults: number,
  resultTokens: number,
): BaseMessage[] {
  const indexes = messages.flatMap((message, index) => (isToolMessage(message) ? [index] : []));
  const verbatim = new Set(indexes.slice(-Math.max(0, keepResults)));

  return messages.map((message, index) => {
    if (!isToolMessage(message)) return message;

    if (!verbatim.has(index) && resultOk(message)) {
      return withContent(
        message,
        JSON.stringify({ ok: true, tool: message.name, note: DIGEST_NOTE }),
      );
    }

    if (estimateTokens(message) <= resultTokens) return message;

    return withContent(
      message,
      JSON.stringify({
        ok: resultOk(message),
        tool: message.name,
        truncated: true,
        note: `The result was longer than one request may carry; only its first ${resultTokens} tokens are shown.`,
        preview: textOf(message).slice(0, Math.floor(resultTokens * CHARS_PER_TOKEN)),
      }),
    );
  });
}

export function trimMessages(
  messages: readonly BaseMessage[],
  options: TrimOptions,
): BaseMessage[] {
  const budget = Math.max(1, Math.floor(options.maxTokens));
  const compacted = compactResults(
    messages,
    options.keepResults ?? DEFAULT_KEEP_RESULTS,
    options.resultTokens ?? DEFAULT_RESULT_TOKENS,
  );

  const starts = compacted.flatMap((message, index) => (isHumanMessage(message) ? [index] : []));
  const candidates = starts.length === 0 ? [0] : starts;

  let start = candidates.at(-1) ?? 0;
  for (const candidate of candidates) {
    if (totalTokens(compacted.slice(candidate)) <= budget) {
      start = candidate;
      break;
    }
  }

  let kept = compacted.slice(start);

  while (kept.length > 0 && isToolMessage(kept[0])) kept.shift();

  if (totalTokens(kept) <= budget) return kept;

  const [first, ...rest] = kept;
  if (first === undefined || !isHumanMessage(first) || typeof first.content !== "string") {
    return kept;
  }

  const available = budget - totalTokens(rest) - MESSAGE_OVERHEAD - 1;
  const characters = Math.max(0, Math.floor(available * CHARS_PER_TOKEN) - TRUNCATED.length);

  kept = [
    new HumanMessage({
      id: first.id,
      content: `${first.content.slice(0, characters)}${TRUNCATED}`,
    }),
    ...rest,
  ];

  return kept;
}

function parseToolOutput(content: unknown): unknown {
  if (typeof content !== "string") return content;

  try {
    return JSON.parse(content) as unknown;
  } catch {
    return content;
  }
}

function idOf(message: BaseMessage, fallback: string): string {
  const id = (message as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 ? id : fallback;
}

export function toUiMessages(messages: readonly BaseMessage[]): UIMessage[] {
  const results = new Map<string, ToolMessage>();
  for (const message of messages) {
    if (isToolMessage(message)) results.set(message.tool_call_id, message);
  }

  const rendered: UIMessage[] = [];
  let generated = 0;
  const nextId = () => `checkpoint-${(generated += 1)}`;

  for (const message of messages) {
    if (isHumanMessage(message)) {
      rendered.push({
        id: idOf(message, nextId()),
        role: "user",
        parts: [{ type: "text", text: textOf(message) }],
      });
      continue;
    }

    if (!isAIMessage(message)) continue;

    const parts: UiPart[] = [];

    const reasoning = reasoningTextOf(message);
    if (reasoning.length > 0) {
      parts.push({ type: "reasoning", text: reasoning, state: "done" });
    }

    for (const call of message.tool_calls ?? []) {
      const callId = call.id ?? "";
      const result = results.get(callId);

      const outputState =
        result === undefined
          ? "input-available"
          : result.status === "error"
            ? "output-error"
            : "output-available";

      parts.push({
        type: `tool-${call.name}`,
        toolCallId: callId,
        toolName: call.name,
        state: outputState,
        input: call.args,
        ...(result === undefined ? {} : { output: parseToolOutput(result.content) }),
      } as UiPart);
    }

    const text = textOf(message);
    if (text.length > 0) parts.push({ type: "text", text });
    if (parts.length === 0) continue;

    const previous = rendered.at(-1);
    if (previous !== undefined && previous.role === "assistant") {
      previous.parts.push(...parts);
      continue;
    }

    rendered.push({ id: idOf(message, nextId()), role: "assistant", parts });
  }

  return rendered;
}

export function cancelledToolResults(
  messages: readonly BaseMessage[],
  newId: () => string = () => crypto.randomUUID(),
): ToolMessage[] {
  const answered = new Set<string>();
  for (const message of messages) {
    if (isToolMessage(message)) answered.add(message.tool_call_id);
  }

  const repairs: ToolMessage[] = [];

  for (const message of messages) {
    if (!isAIMessage(message)) continue;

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
