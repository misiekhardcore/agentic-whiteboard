export type ToolPart = {
  type: string;
  toolName?: unknown;
  toolCallId?: unknown;
  state?: unknown;
  input?: unknown;
  output?: unknown;
};

export function toolNameOf(part: ToolPart): string | null {
  if (part.type === "dynamic-tool") {
    return typeof part.toolName === "string" ? part.toolName : null;
  }

  return part.type.startsWith("tool-") ? part.type.slice("tool-".length) : null;
}
