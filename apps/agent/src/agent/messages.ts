import { ToolMessage, isAIMessage, isHumanMessage, isToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { UIDataTypes, UIMessage, UIMessagePart, UITools } from "ai";

import { reasoningTextOf } from "./reasoning";

type UiPart = UIMessagePart<UIDataTypes, UITools>;

function textOf(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content;

  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

export function trimMessages(messages: readonly BaseMessage[], budget = 24_000): BaseMessage[] {
  let total = 0;
  const kept: BaseMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message === undefined) continue;
    const tokens = textOf(message).length;
    if (kept.length > 0 && total + tokens > budget) break;
    total += tokens;
    kept.unshift(message);
  }
  while (kept.length > 0 && isToolMessage(kept[0])) kept.shift();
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
