import type { UIMessage } from "ai";

export type CanvasHandoverRecords = {
  shapes: unknown[];
  bindings: unknown[];
  remove: string[];
};

export type CanvasHandover = {
  id: string;
  records: CanvasHandoverRecords;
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

export function canvasHandoverOf(part: UIMessage["parts"][number]): CanvasHandover | null {
  const view = part as PartView;
  const toolName = toolNameOf(view);

  if (toolName === null || !toolName.startsWith("canvas.")) return null;
  if (view.state !== "output-available") return null;
  if (typeof view.toolCallId !== "string") return null;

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
