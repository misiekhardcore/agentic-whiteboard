import { toUIMessageStream } from "@ai-sdk/langchain";
import type { ToUIMessageStreamOptions } from "@ai-sdk/langchain";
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

export function toAgentUiStream<TState = unknown>(
  events: AsyncIterable<unknown> | ReadableStream<unknown>,
  options: ToUIMessageStreamOptions<TState> & {
    toolOutputs?: ReadonlyMap<string, unknown>;
  } = {},
): ReadableStream<UIMessageChunk> {
  const { toolOutputs = new Map(), ...callbacks } = options;

  const upstream = toUIMessageStream(events as UiStreamSource, {
    ...callbacks,
    sendStart: false,
    sendFinish: false,
  });

  return upstream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === "error") return;
        controller.enqueue(normalizeUiChunk(chunk, toolOutputs));
      },
    }),
  );
}
