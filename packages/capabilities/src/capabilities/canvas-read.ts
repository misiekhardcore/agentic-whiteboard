import { canvasBounds, canvasShapeName, isCanvasContent, sortCanvasShapes } from "@v2/contracts";
import type { CanvasBinding, CanvasShape, FocusedShapeOrUnknown, Snapshot } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor, focusedShapeSchema } from "./canvas-write";

const MAX_SHAPES = 200;
const CLUSTER_MARGIN = 40;

const unknownShapeSchema = z.object({
  type: z.literal("unknown"),
  id: z.string(),
  record: z.custom<CanvasShape>(),
});

const clusterSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  shapeIds: z.array(z.string()),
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

function boundsOverlap(
  left: ReturnType<typeof canvasBounds>,
  right: ReturnType<typeof canvasBounds>,
) {
  return !(
    left.x + left.w + CLUSTER_MARGIN < right.x ||
    right.x + right.w + CLUSTER_MARGIN < left.x ||
    left.y + left.h + CLUSTER_MARGIN < right.y ||
    right.y + right.h + CLUSTER_MARGIN < left.y
  );
}

/** Groups near shapes into the clusters the model reasons about. */
function clustersOf(shapes: readonly CanvasShape[]) {
  const groups: CanvasShape[][] = [];

  for (const shape of shapes) {
    const box = canvasBounds([shape]);
    const group = groups.find((candidate) => boundsOverlap(canvasBounds(candidate), box));
    if (group === undefined) groups.push([shape]);
    else group.push(shape);
  }

  return groups.map((group) => {
    const bounds = canvasBounds(group);
    return {
      x: bounds.x,
      y: bounds.y,
      w: bounds.w,
      h: bounds.h,
      shapeIds: group.map((shape) => canvasShapeName(shape.id)),
    };
  });
}

/**
 * `canvas.read`: the board as focused shapes and their clusters, in z-order.
 * It declares no change and never returns raw store records, so the model
 * reads the same vocabulary it writes.
 */
export const canvasRead = defineCapability<
  { workspaceId: string },
  {
    revision: string;
    shapes: FocusedShapeOrUnknown[];
    clusters: { x: number; y: number; w: number; h: number; shapeIds: string[] }[];
  },
  WorkspaceRecord
>({
  name: "canvas.read",
  description:
    "Read the workspace canvas as focused shapes in board order, with the clusters their positions form. Use it before changing a board, because it names the ids every other verb takes.",
  effect: "read",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({
    revision: z.string(),
    shapes: z.array(z.union([focusedShapeSchema, unknownShapeSchema])),
    clusters: z.array(clusterSchema),
  }),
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
      clusters: clustersOf(shapes),
    });
  },
});
