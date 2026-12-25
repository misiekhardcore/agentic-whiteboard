import { toUIMessageStream } from "@ai-sdk/langchain";
import type { ToUIMessageStreamOptions } from "@ai-sdk/langchain";
import { isPlan, isRecord } from "@v2/contracts";
import type { Plan } from "@v2/contracts";
import type { UIMessageChunk } from "ai";

import { parseToolOutput, toolErrorText } from "./messages";

type UiStreamSource = Parameters<typeof toUIMessageStream>[0];

export function normalizeUiChunk(
  chunk: UIMessageChunk,
  toolOutputs: ReadonlyMap<string, unknown> = new Map(),
): UIMessageChunk {
  switch (chunk.type) {
    case "tool-output-available":
      return {
        ...chunk,
        output: toolOutputs.has(chunk.toolCallId)
          ? toolOutputs.get(chunk.toolCallId)
          : parseToolOutput(chunk.output),
      };
    case "tool-output-error":
      return {
        ...chunk,
        errorText: toolErrorText(chunk.errorText, toolOutputs.get(chunk.toolCallId)),
      };
    default:
      return chunk;
  }
}

function eventParts(event: unknown): readonly [unknown, unknown] | null {
  if (!Array.isArray(event)) return null;
  const tuple: readonly unknown[] = event;
  return tuple.length === 3 ? [tuple[1], tuple[2]] : [tuple[0], tuple[1]];
}

function planFromEvent(event: unknown): Plan | null | undefined {
  const parts = eventParts(event);
  if (parts === null) return undefined;
  const [type, data] = parts;
  if (type !== "values" || !isRecord(data) || !("plan" in data)) return undefined;
  if (data.plan === null) return null;
  return isPlan(data.plan) ? data.plan : undefined;
}

async function* iterateEvents(
  events: AsyncIterable<unknown> | ReadableStream<unknown>,
): AsyncGenerator<unknown> {
  if (!("getReader" in events)) {
    yield* events;
    return;
  }

  const reader = events.getReader();
  let next = await reader.read();
  while (!next.done) {
    yield next.value;
    next = await reader.read();
  }
}

export function toAgentUiStream<TState = unknown>(
  events: AsyncIterable<unknown> | ReadableStream<unknown>,
  options: ToUIMessageStreamOptions<TState> & {
    toolOutputs?: ReadonlyMap<string, unknown>;
  } = {},
): ReadableStream<UIMessageChunk> {
  const { toolOutputs = new Map(), ...callbacks } = options;
  const pending: UIMessageChunk[] = [];
  let lastPlanKey: string | null | undefined;
  let currentPlan: Plan | null = null;

  async function* watched(): AsyncGenerator<unknown> {
    for await (const event of iterateEvents(events)) {
      const plan = planFromEvent(event);
      if (plan !== undefined) {
        currentPlan = plan;
        const key = plan === null ? null : JSON.stringify(plan);
        if (key !== lastPlanKey) {
          lastPlanKey = key;
          if (plan !== null) pending.push({ type: "data-plan", data: plan });
        }
      }
      yield event;
    }
    if (currentPlan !== null && lastPlanKey !== JSON.stringify(currentPlan)) {
      pending.push({ type: "data-plan", data: currentPlan });
    }
  }

  const upstream = toUIMessageStream(watched() as UiStreamSource, {
    ...callbacks,
    sendStart: false,
    sendFinish: false,
  });

  function flush(controller: TransformStreamDefaultController<UIMessageChunk>) {
    while (pending.length > 0) {
      const chunk = pending.shift();
      if (chunk !== undefined) controller.enqueue(chunk);
    }
  }

  return upstream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === "error") return;
        flush(controller);
        controller.enqueue(normalizeUiChunk(chunk, toolOutputs));
      },
      flush(controller) {
        flush(controller);
      },
    }),
  );
}
