import { isRecord } from "@v2/contracts";
import type { TLRecord } from "tldraw";

export type CanvasHandoverRecords = {
  shapes: TLRecord[];
  bindings: TLRecord[];
  remove: string[];
};

export type CanvasHandover = {
  id: string;
  records: CanvasHandoverRecords;
  revision?: number;
};

export type ToolPart = {
  type: string;
  toolName?: unknown;
  toolCallId?: unknown;
  state?: unknown;
  input?: unknown;
  output?: unknown;
};

export type ToolPartMessage = {
  parts: readonly ToolPart[];
};

function toolNameOf(part: ToolPart): string | null {
  if (part.type === "dynamic-tool") {
    return typeof part.toolName === "string" ? part.toolName : null;
  }

  return part.type.startsWith("tool-") ? part.type.slice("tool-".length) : null;
}

function isTLRecord(value: unknown): value is TLRecord {
  return isRecord(value) && typeof value.id === "string" && typeof value.typeName === "string";
}

function recordsOf(value: unknown): CanvasHandoverRecords | null {
  if (!isRecord(value)) return null;
  const { shapes, bindings, remove } = value;
  if (!Array.isArray(shapes) || !Array.isArray(bindings) || !Array.isArray(remove)) return null;
  if (!remove.every((id) => typeof id === "string")) return null;
  if (!shapes.every(isTLRecord) || !bindings.every(isTLRecord)) return null;

  return { shapes, bindings, remove };
}

export function canvasHandoverOf(part: ToolPart): CanvasHandover | null {
  const toolName = toolNameOf(part);

  if (toolName === null || !toolName.startsWith("canvas_")) return null;
  if (part.state !== "output-available") return null;
  if (typeof part.toolCallId !== "string") return null;

  const output = part.output;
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

export function canvasHandoversOf(messages: readonly ToolPartMessage[]): CanvasHandover[] {
  const handovers: CanvasHandover[] = [];

  for (const message of messages) {
    for (const part of message.parts) {
      const handover = canvasHandoverOf(part);
      if (handover !== null) handovers.push(handover);
    }
  }

  return handovers;
}
