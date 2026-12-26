import { isPlan, PLAN_TOOL_NAME } from "@v2/contracts";
import type { Plan } from "@v2/contracts";
import type { UIMessage } from "ai";

import { toolNameOf } from "../tool-part";
import type { ToolPart } from "../tool-part";

function planInputOf(part: ToolPart): Plan | null {
  if (toolNameOf(part) !== PLAN_TOOL_NAME) return null;
  return isPlan(part.input) ? part.input : null;
}

export function isPlanToolPart(part: ToolPart): boolean {
  return toolNameOf(part) === PLAN_TOOL_NAME;
}

export function planOfMessage(message: UIMessage): Plan | null {
  for (let index = message.parts.length - 1; index >= 0; index -= 1) {
    const part = message.parts[index];
    if (part === undefined) continue;

    const plan = planInputOf(part);
    if (plan !== null) return plan;
  }

  return null;
}
