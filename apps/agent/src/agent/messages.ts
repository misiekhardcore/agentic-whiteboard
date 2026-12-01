import { ToolMessage, isAIMessage, isHumanMessage, isToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { UIDataTypes, UIMessage, UIMessagePart, UITools } from "ai";

import { reasoningTextOf } from "./reasoning";

type UiPart = UIMessagePart<UIDataTypes, UITools>;

function textOf(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content;

  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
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

/**
 * A tool call and its result are parts of one assistant message, so the panel
 * never sees a tool role.
 */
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

    // The checkpoint keeps the model's thinking beside its answer, so a reload
    // shows the same reasoning the stream painted.
    const reasoning = reasoningTextOf(message);
    if (reasoning.length > 0) {
      parts.push({ type: "reasoning", text: reasoning, state: "done" });
    }

    for (const call of message.tool_calls ?? []) {
      const callId = call.id ?? "";
      const result = results.get(callId);

      parts.push({
        type: `tool-${call.name}`,
        toolCallId: callId,
        toolName: call.name,
        state: result === undefined ? "input-available" : "output-available",
        input: call.args,
        ...(result === undefined ? {} : { output: parseToolOutput(result.content) }),
      } as UiPart);
    }

    const text = textOf(message);
    if (text.length > 0) parts.push({ type: "text", text });
    if (parts.length === 0) continue;

    // The model turn that called a tool and the turn that answered it are one
    // message to the person reading the thread.
    const previous = rendered.at(-1);
    if (previous !== undefined && previous.role === "assistant") {
      previous.parts.push(...parts);
      continue;
    }

    rendered.push({ id: idOf(message, nextId()), role: "assistant", parts });
  }

  return rendered;
}

export function modelView(messages: readonly BaseMessage[], budget = 24_000): BaseMessage[] {
  const kept: BaseMessage[] = [];
  let total = 0;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined) continue;

    total += textOf(message).length;
    if (kept.length > 0 && total > budget) break;
    kept.unshift(message);
  }

  // Never start the view with a tool result whose call was trimmed away.
  while (kept.length > 0 && isToolMessage(kept[0])) kept.shift();

  return kept;
}

/**
 * A stop, an abort or a crash between a model call and its tools leaves an
 * assistant tool call with no result, which providers reject on the next turn.
 * Before every model call the service closes each such call as cancelled.
 */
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
