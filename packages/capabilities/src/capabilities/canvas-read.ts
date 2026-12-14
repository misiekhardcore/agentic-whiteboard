import { canvasShapeName, isCanvasContent, isCanvasGeo, sortCanvasShapes } from "@v2/contracts";
import type { CanvasBinding, CanvasShape, FocusedShapeOrUnknown, Snapshot } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCanvasCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor } from "./canvas-write";

const MAX_SHAPES = 200;

type CanvasReadOutput = {
  revision: string;
  summary: string;
  shapes: FocusedShapeOrUnknown[];
  total: number;
  truncated: boolean;
};

function summaryOf(shapes: readonly CanvasShape[]): string {
  if (shapes.length === 0) return "The canvas is empty.";

  const counts = new Map<string, number>();
  for (const shape of shapes) counts.set(shape.type, (counts.get(shape.type) ?? 0) + 1);

  const parts = [...counts.entries()]
    .sort(([leftType, leftCount], [rightType, rightCount]) =>
      leftCount === rightCount ? leftType.localeCompare(rightType) : rightCount - leftCount,
    )
    .map(([type, count]) => `${count} ${type}`);

  return `${shapes.length} ${shapes.length === 1 ? "shape" : "shapes"}: ${parts.join(", ")}.`;
}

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

function focusedOf(shape: CanvasShape, bindings: readonly CanvasBinding[]): FocusedShapeOrUnknown {
  const id = canvasShapeName(shape.id);
  const props = shape.props;
  const base = { id, x: shape.x, y: shape.y };
  const text = textOf(props.richText);
  const color = typeof props.color === "string" ? props.color : undefined;

  switch (shape.type) {
    case "geo": {
      const geo = isCanvasGeo(props.geo) ? props.geo : undefined;
      return {
        ...base,
        type: "geo",
        w: numberProp(props.w),
        h: numberProp(props.h),
        ...(geo === undefined ? {} : { geo }),
        text,
        color,
      };
    }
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

export const canvasRead = defineCanvasCapability<
  { workspaceId: string },
  CanvasReadOutput,
  WorkspaceRecord
>({
  name: "canvas.read",
  ports: ["workspaces", "rooms"],
  description: "Read canvas shapes in z-order with the ids the write verbs take.",
  input: z.object({ workspaceId: z.string().min(1) }),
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
      return refusal("unavailable", "The canvas is unavailable right now.", {
        hint: "Tell the person the canvas is unavailable; do not describe shapes you did not read.",
      });
    }

    if (!isCanvasContent(snapshot.content)) {
      return refusal("unavailable", "The canvas service returned no readable shapes.", {
        hint: "Read the canvas again before you describe or change it.",
      });
    }

    const all = sortCanvasShapes(snapshot.content.shapes);
    const shapes = all.slice(0, MAX_SHAPES);
    const bindings = snapshot.content.bindings;

    return success({
      revision: snapshot.revision,
      summary: summaryOf(all),
      shapes: shapes.map((shape) => focusedOf(shape, bindings)),
      total: all.length,
      truncated: all.length > shapes.length,
    });
  },
});
