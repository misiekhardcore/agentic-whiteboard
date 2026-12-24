import type { BaseMessage } from "@langchain/core/messages";

function blockText(block: unknown): string {
  if (typeof block !== "object" || block === null) return "";

  const type = "type" in block ? block.type : undefined;
  const reasoning = "reasoning" in block ? block.reasoning : undefined;
  const thinking = "thinking" in block ? block.thinking : undefined;
  if (type === "reasoning" && typeof reasoning === "string") return reasoning;
  if (type === "thinking" && typeof thinking === "string") return thinking;
  return "";
}

export function reasoningTextOf(message: BaseMessage): string {
  const standard = message.contentBlocks.map(blockText).join("");
  if (standard.length > 0) return standard;

  const metadata = message.additional_kwargs;

  for (const candidate of [metadata.reasoning_content, metadata.reasoning]) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }

  return "";
}
