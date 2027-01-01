import type { UIMessage } from "ai";

export function answerShowsContent(messages: readonly UIMessage[]): boolean {
  const last = messages.at(-1);

  if (last === undefined || last.role !== "assistant") return false;

  return last.parts.some((part) => part.type !== "step-start");
}

export function actionTextOf(message: UIMessage): string {
  const text = message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");

  return text.trim().length === 0 ? "" : text;
}
