import type { BaseMessage } from "@langchain/core/messages";

function blockText(block: unknown): string {
  if (typeof block !== "object" || block === null) return "";

  const { type, reasoning } = block as { type?: unknown; reasoning?: unknown };
  return type === "reasoning" && typeof reasoning === "string" ? reasoning : "";
}

/**
 * The thinking a provider hands over with a message or one of its chunks.
 *
 * No provider-independent field exists for it: an OpenAI-compatible endpoint
 * puts it in `additional_kwargs.reasoning_content`, a client that follows the
 * content-block convention sends a `reasoning` block, and a model that thinks
 * without telling anyone sends neither. All of them read the same here, and an
 * absent channel is an empty string rather than an error.
 */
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
