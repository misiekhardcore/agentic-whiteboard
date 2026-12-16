import { toUIMessageStream } from "@ai-sdk/langchain";
import type { UIMessageChunk } from "ai";

import { parseToolOutput } from "./messages";
import { capabilityNameOf } from "./wire";

export function normalizeUiChunk(
  chunk: UIMessageChunk,
  toolOutputs: ReadonlyMap<string, unknown> = new Map(),
): UIMessageChunk {
  switch (chunk.type) {
    case "tool-input-start":
    case "tool-input-available":
      return { ...chunk, toolName: capabilityNameOf(chunk.toolName) };
    case "tool-output-available":
      return {
        ...chunk,
        output: toolOutputs.has(chunk.toolCallId)
          ? toolOutputs.get(chunk.toolCallId)
          : parseToolOutput(chunk.output),
      };
    default:
      return chunk;
  }
}

export function toAgentUiStream(
  events: AsyncIterable<unknown>,
  toolOutputs: ReadonlyMap<string, unknown> = new Map(),
): ReadableStream<UIMessageChunk> {
  const upstream = toUIMessageStream(events as never, { sendStart: false, sendFinish: false });

  return upstream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        controller.enqueue(normalizeUiChunk(chunk, toolOutputs));
      },
    }),
  );
}
