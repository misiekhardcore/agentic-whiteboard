import type { UIMessage } from "ai";

/** The record lists a canvas tool result carries, as the board applies them. */
export type CanvasHandoverRecords = {
  shapes: unknown[];
  bindings: unknown[];
  remove: string[];
};

export type CanvasHandover = {
  /**
   * The action id the room recorded: the run-scoped replay key, which is what
   * the ack names. The provider's tool call id is not it — the room has never
   * seen that value, so an ack carrying it is a conflict.
   */
  id: string;
  records: CanvasHandoverRecords;
  /** The revision the board's ack must name, when the result carries one. */
  revision?: number;
};

type PartView = {
  type: string;
  toolName?: unknown;
  toolCallId?: unknown;
  state?: unknown;
  output?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The tool name a part carries: `tool-<name>` for a tool the panel knows, or
 * the `toolName` field of a dynamic part. The registry names canvas tools with
 * a dot (`canvas.create`), which is why this reads the name and never a
 * `tool-canvas-` prefix.
 */
function toolNameOf(part: PartView): string | null {
  if (part.type === "dynamic-tool") {
    return typeof part.toolName === "string" ? part.toolName : null;
  }

  return part.type.startsWith("tool-") ? part.type.slice("tool-".length) : null;
}

function recordsOf(value: unknown): CanvasHandoverRecords | null {
  if (!isRecord(value)) return null;
  const { shapes, bindings, remove } = value;
  if (!Array.isArray(shapes) || !Array.isArray(bindings) || !Array.isArray(remove)) return null;
  if (!remove.every((id) => typeof id === "string")) return null;

  return { shapes, bindings, remove };
}

/**
 * The records a finished canvas call hands to the open board, or null when the
 * part is not one. Only a client-mode result is published: a server-applied
 * action is already on the board.
 */
export function canvasHandoverOf(part: UIMessage["parts"][number]): CanvasHandover | null {
  const view = part as PartView;
  const toolName = toolNameOf(view);

  if (toolName === null || !toolName.startsWith("canvas.")) return null;
  if (view.state !== "output-available") return null;
  if (typeof view.toolCallId !== "string") return null;
  // A part without its own call id is not a finished call the panel may act on.

  const output = view.output;
  if (!isRecord(output) || output.mode !== "client") return null;
  if (typeof output.actionId !== "string") return null;

  const records = recordsOf(output.records);
  if (records === null) return null;

  return {
    id: output.actionId,
    records,
    revision: typeof output.ackRevision === "number" ? output.ackRevision : undefined,
  };
}

/** Every finished canvas handover across a conversation, oldest first. */
export function canvasHandoversOf(messages: readonly UIMessage[]): CanvasHandover[] {
  const handovers: CanvasHandover[] = [];

  for (const message of messages) {
    for (const part of message.parts) {
      const handover = canvasHandoverOf(part);
      if (handover !== null) handovers.push(handover);
    }
  }

  return handovers;
}
