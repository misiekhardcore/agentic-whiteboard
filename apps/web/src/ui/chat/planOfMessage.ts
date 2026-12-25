import { isPlan } from "@v2/contracts";
import type { Plan } from "@v2/contracts";
import type { UIMessage } from "ai";

export function planOfMessage(message: UIMessage): Plan | null {
  for (let index = message.parts.length - 1; index >= 0; index -= 1) {
    const part = message.parts[index];
    if (part?.type === "data-plan" && "data" in part && isPlan(part.data)) return part.data;
  }

  return null;
}
