import type { BaseMessage } from "@langchain/core/messages";

export function reasoningTextOf(message: BaseMessage): string {
  const metadata = message.additional_kwargs as {
    reasoning_content?: unknown;
    reasoning?: unknown;
  };

  for (const candidate of [metadata.reasoning_content, metadata.reasoning]) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }

  return message.contentBlocks
    .filter((block) => block.type === "reasoning")
    .map((block) => block.reasoning)
    .join("");
}
