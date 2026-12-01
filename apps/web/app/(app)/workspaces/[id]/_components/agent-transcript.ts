import type { UIMessage } from "ai";

/**
 * Whether the answer being streamed already shows something.
 *
 * Only an assistant message can end the wait. The user's own message becomes
 * the last one the moment it is sent, so counting any message with text would
 * hide the indicator for the whole turn — exactly the stretch it exists for.
 */
export function answerShowsContent(messages: readonly UIMessage[]): boolean {
  const last = messages.at(-1);

  if (last === undefined || last.role !== "assistant") return false;

  return last.parts.some((part) => part.type !== "step-start");
}

/**
 * The text a message's action row works on, or nothing when there is none.
 *
 * Only the answer's own text counts: the thinking and the tool calls are not
 * what a reader copies or asks to hear, and a message carrying just those has
 * nothing to offer, so the row stays away instead of showing dead controls.
 */
export function actionTextOf(message: UIMessage): string {
  const text = message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");

  return text.trim().length === 0 ? "" : text;
}
