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
