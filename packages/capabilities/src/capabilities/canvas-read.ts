import { canvasShapeName, isCanvasContent, sortCanvasShapes } from "@v2/contracts";
import type {
  CanvasBinding,
  CanvasShape,
  FocusedShapeOrUnknown,
  OutputSchema,
  Snapshot,
} from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor, focusedShapeSchema } from "./canvas-write";

const MAX_SHAPES = 200;

const unknownShapeSchema = z.object({
  type: z.literal("unknown"),
  id: z.string(),
  record: z.custom<CanvasShape>(),
});

function textOf(richText: unknown): string | undefined {
  if (typeof richText !== "object" || richText === null) return undefined;
  const content = (richText as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;

  const parts: string[] = [];
  for (const block of content) {
    const inner = (block as { content?: unknown }).content;
    if (!Array.isArray(inner)) continue;
    for (const node of inner) {
      const text = (node as { text?: unknown }).text;
      if (typeof text === "string") parts.push(text);
    }
  }

  return parts.join("") || undefined;
}

function numberProp(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

/** The model's view of one record: a focused intent, or an unknown record whole. */
function focusedOf(shape: CanvasShape, bindings: readonly CanvasBinding[]): FocusedShapeOrUnknown {
  const id = canvasShapeName(shape.id);
  const props = shape.props;
  const base = { id, x: shape.x, y: shape.y };
  const text = textOf(props.richText);
  const color = typeof props.color === "string" ? props.color : undefined;

  switch (shape.type) {
    case "geo":
      return {
        ...base,
        type: "geo",
        w: numberProp(props.w),
        h: numberProp(props.h),
        geo: typeof props.geo === "string" ? (props.geo as "rectangle") : undefined,
        text,
        color,
      };
    case "text":
      return { ...base, type: "text", w: numberProp(props.w), text: text ?? "", color };
    case "note":
      return { ...base, type: "note", text, color };
    case "arrow": {
      const attached = bindings.filter((binding) => binding.fromId === shape.id);
      const target = (terminal: "start" | "end") =>
        attached.find((binding) => binding.props.terminal === terminal)?.toId;

      const start = target("start");
      const end = target("end");
      return {
        ...base,
        type: "arrow",
        ...(start === undefined ? {} : { fromId: canvasShapeName(start) }),
        ...(end === undefined ? {} : { toId: canvasShapeName(end) }),
        text,
        color,
      };
    }
    case "line":
      return { ...base, type: "line", color };
    case "draw":
      return { ...base, type: "draw", color };
    default:
      return { type: "unknown", id, record: shape };
  }
}

/**
 * `canvas.read`: the board as focused shapes, in z-order. It declares no
 * change and never returns raw store records, so the model reads the same
 * vocabulary it writes.
 */
export const canvasRead = defineCapability<
  { workspaceId: string },
  { revision: string; shapes: FocusedShapeOrUnknown[] },
  WorkspaceRecord
>({
  name: "canvas.read",
  description: "Read the canvas as focused shapes; names the ids other verbs take.",
  effect: "read",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({ workspaceId: z.string().min(1) }),
  // The flat shape schema is the model-facing contract; the read output is
  // validated against it and stays narrowed to the focused union for callers.
  output: z.object({
    revision: z.string(),
    shapes: z.array(z.union([focusedShapeSchema, unknownShapeSchema])),
  }) as unknown as OutputSchema<{ revision: string; shapes: FocusedShapeOrUnknown[] }>,
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.read", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    let snapshot: Snapshot;
    try {
      snapshot = await context.rooms.snapshot(canvasRoomFor(workspace));
    } catch {
      return refusal("unavailable", "The canvas is unavailable right now.");
    }

    if (!isCanvasContent(snapshot.content)) {
      return refusal("unavailable", "The canvas service returned no readable shapes.");
    }

    const shapes = sortCanvasShapes(snapshot.content.shapes).slice(0, MAX_SHAPES);
    const bindings = snapshot.content.bindings;

    return success({
      revision: snapshot.revision,
      shapes: shapes.map((shape) => focusedOf(shape, bindings)),
    });
  },
});
