import { isRecord, sortCanvasShapes } from "@v2/contracts";
import type { CanvasBinding, CanvasContent, CanvasShape } from "@v2/contracts";

export type Box = { minX: number; minY: number; maxX: number; maxY: number };
export type Point = { x: number; y: number };

const COLORS: Record<string, string> = {
  black: "#1d1d1f",
  grey: "#6b7280",
  "light-violet": "#8b5cf6",
  violet: "#6d28d9",
  blue: "#2563eb",
  "light-blue": "#0ea5e9",
  yellow: "#ca8a04",
  orange: "#ea580c",
  green: "#16a34a",
  "light-green": "#65a30d",
  "light-red": "#ef4444",
  red: "#dc2626",
  white: "#9ca3af",
};

export function numberProp(props: Record<string, unknown>, key: string, fallback: number): number {
  const value = props[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function stringProp(props: Record<string, unknown>, key: string): string | null {
  const value = props[key];
  return typeof value === "string" ? value : null;
}

export function colorOf(name: string | null): string {
  if (name === null) return COLORS.black ?? "#1d1d1f";
  return COLORS[name] ?? COLORS.black ?? "#1d1d1f";
}

function pointOf(value: unknown): Point | null {
  if (!isRecord(value)) return null;
  const x = value.x;
  const y = value.y;
  if (typeof x !== "number" || !Number.isFinite(x)) return null;
  if (typeof y !== "number" || !Number.isFinite(y)) return null;
  return { x, y };
}

export function pointsOf(value: unknown): Point[] {
  if (Array.isArray(value)) {
    return value.map(pointOf).filter((point): point is Point => point !== null);
  }
  if (!isRecord(value)) return [];

  return Object.entries(value)
    .map(([key, entry]) => ({ key, point: pointOf(entry) }))
    .filter((entry): entry is { key: string; point: Point } => entry.point !== null)
    .sort((left, right) => Number(left.key) - Number(right.key))
    .map((entry) => entry.point);
}

export function richTextText(value: unknown): string {
  if (!isRecord(value)) return "";
  if (typeof value.text === "string") return value.text;
  if (!Array.isArray(value.content)) return "";
  return value.content
    .map((child) =>
      isRecord(child) && child.type === "paragraph"
        ? `${richTextText(child)}\n`
        : richTextText(child),
    )
    .join("");
}

export function labelOf(shape: CanvasShape, key = "richText"): string {
  const rich = richTextText(shape.props[key]);
  if (rich.trim().length > 0) return rich.trim();
  return stringProp(shape.props, "text")?.trim() ?? "";
}

export function sizeOf(shape: CanvasShape): { w: number; h: number } {
  if (shape.type === "note") {
    return {
      w: numberProp(shape.props, "w", 200),
      h: numberProp(shape.props, "h", 200),
    };
  }
  if (shape.type === "text") {
    const w = numberProp(shape.props, "w", 200);
    const label = labelOf(shape);
    const lines = label.length === 0 ? 1 : Math.ceil(label.length / 28);
    return { w, h: numberProp(shape.props, "h", 24 * lines) };
  }
  return {
    w: Math.max(1, numberProp(shape.props, "w", 100)),
    h: Math.max(1, numberProp(shape.props, "h", 100)),
  };
}

function arrowPointsOf(
  shape: CanvasShape,
  props: Record<string, unknown>,
): { start: Point; end: Point } {
  const start = pointOf(props.start) ?? { x: 0, y: 0 };
  const end = pointOf(props.end) ?? { x: 200, y: 0 };
  return {
    start: { x: shape.x + start.x, y: shape.y + start.y },
    end: { x: shape.x + end.x, y: shape.y + end.y },
  };
}

function localPoints(shape: CanvasShape): Point[] {
  if (shape.type === "arrow") {
    const arrow = arrowPointsOf(shape, shape.props);
    return [arrow.start, arrow.end];
  }
  if (shape.type === "line") return pointsOf(shape.props.points);
  if (shape.type === "draw") {
    const segments = shape.props.segments;
    if (!Array.isArray(segments)) return [];
    return segments.flatMap((segment) => (isRecord(segment) ? pointsOf(segment.points) : []));
  }
  return [];
}

export function extentOf(shape: CanvasShape): Box {
  if (shape.type === "arrow" || shape.type === "line" || shape.type === "draw") {
    const points = localPoints(shape);
    if (points.length > 0) {
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      return {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
      };
    }
  }
  const size = sizeOf(shape);
  return {
    minX: shape.x,
    minY: shape.y,
    maxX: shape.x + size.w,
    maxY: shape.y + size.h,
  };
}

export function boundsOf(content: CanvasContent): Box | null {
  const shapes = sortCanvasShapes(content.shapes);
  if (shapes.length === 0) return null;

  const boxes = shapes.map(extentOf);
  return {
    minX: Math.min(...boxes.map((box) => box.minX)),
    minY: Math.min(...boxes.map((box) => box.minY)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    maxY: Math.max(...boxes.map((box) => box.maxY)),
  };
}

export function shapeCenter(shape: CanvasShape): Point {
  const box = extentOf(shape);
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

export function boundArrowPoints(
  shape: CanvasShape,
  byId: ReadonlyMap<string, CanvasShape>,
  bindings: readonly CanvasBinding[],
): { start: Point; end: Point } {
  const fallback = arrowPointsOf(shape, shape.props);
  const own = bindings.filter((binding) => binding.fromId === shape.id);

  const endpoint = (terminal: "start" | "end"): Point => {
    const binding = own.find((entry) => entry.props.terminal === terminal);
    if (binding === undefined) return fallback[terminal];
    const target = byId.get(binding.toId);
    return target === undefined ? fallback[terminal] : shapeCenter(target);
  };

  return { start: endpoint("start"), end: endpoint("end") };
}
