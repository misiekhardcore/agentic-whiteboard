import type { BaseMessage } from "@langchain/core/messages";

function blockText(block: unknown): string {
  if (typeof block !== "object" || block === null) return "";

  const { type, reasoning } = block as { type?: unknown; reasoning?: unknown };
  return type === "reasoning" && typeof reasoning === "string" ? reasoning : "";
}

export function reasoningTextOf(message: BaseMessage): string {
  const metadata = message.additional_kwargs as {
    reasoning_content?: unknown;
    reasoning?: unknown;
  };

  for (const candidate of [metadata.reasoning_content, metadata.reasoning]) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }

  if (!Array.isArray(message.content)) return "";

  return message.content.map(blockText).join("");
}
