"use client";

import { isRecord } from "@v2/contracts";
import { type Editor, type TLShape } from "tldraw";

import { normalizeShapeId } from "@/src/ui/comments/anchors";

const centerAnchor = 0.5;
const maximumQuoteLength = 200;

export function shapeLabel(shape: TLShape): string {
  const props: unknown = shape.props;
  if (isRecord(props) && typeof props.text === "string" && props.text.trim().length > 0) {
    return props.text.trim().slice(0, maximumQuoteLength);
  }
  return shape.type.length > 0 ? `${shape.type} shape` : "Canvas shape";
}

export type CanvasDraftPin = {
  shapeId: string | null;
  anchorX: number;
  anchorY: number;
  quote: string;
  left: number;
  top: number;
};

function toContainerPoint(
  container: HTMLElement | null,
  clientX: number,
  clientY: number,
): { left: number; top: number } {
  const box = container?.getBoundingClientRect();
  return box === undefined
    ? { left: 0, top: 0 }
    : { left: clientX - box.left, top: clientY - box.top };
}

function withContainerPoint(
  draft: Omit<CanvasDraftPin, "left" | "top">,
  container: HTMLElement | null,
  clientX: number,
  clientY: number,
): CanvasDraftPin {
  return { ...draft, ...toContainerPoint(container, clientX, clientY) };
}

export function canvasDraftFromClick(
  editor: Editor,
  container: HTMLElement | null,
  click: { clientX: number; clientY: number },
): CanvasDraftPin {
  const point = editor.screenToPage({ x: click.clientX, y: click.clientY });
  const shapes = editor.getCurrentPageShapes();
  let picked: { shapeId: string; anchorX: number; anchorY: number; quote: string } | null = null;
  for (let index = shapes.length - 1; index >= 0; index -= 1) {
    const shape = shapes[index];
    if (shape === undefined) continue;
    const bounds = editor.getShapePageBounds(shape.id);
    if (bounds === undefined) continue;
    if (
      point.x < bounds.x ||
      point.x > bounds.x + bounds.w ||
      point.y < bounds.y ||
      point.y > bounds.y + bounds.h
    ) {
      continue;
    }
    picked = {
      shapeId: normalizeShapeId(String(shape.id)),
      anchorX: bounds.w === 0 ? centerAnchor : (point.x - bounds.x) / bounds.w,
      anchorY: bounds.h === 0 ? centerAnchor : (point.y - bounds.y) / bounds.h,
      quote: shapeLabel(shape),
    };
    break;
  }
  if (picked === null) {
    return withContainerPoint(
      { shapeId: null, anchorX: point.x, anchorY: point.y, quote: "Canvas comment" },
      container,
      click.clientX,
      click.clientY,
    );
  }
  return withContainerPoint(picked, container, click.clientX, click.clientY);
}

export function canvasDraftFromSelection(
  editor: Editor,
  container: HTMLElement | null,
): CanvasDraftPin {
  const selected = editor.getSelectedShapes();
  const shape = selected[0];
  if (shape !== undefined) {
    const bounds = editor.getShapePageBounds(shape.id);
    if (bounds !== undefined) {
      const screen = editor.pageToScreen({
        x: bounds.x + bounds.w / 2,
        y: bounds.y + bounds.h / 2,
      });
      return withContainerPoint(
        {
          shapeId: normalizeShapeId(String(shape.id)),
          anchorX: centerAnchor,
          anchorY: centerAnchor,
          quote: shapeLabel(shape),
        },
        container,
        screen.x,
        screen.y,
      );
    }
  }
  const viewport = editor.getViewportPageBounds();
  const point = {
    x: viewport.x + viewport.w * centerAnchor,
    y: viewport.y + viewport.h * centerAnchor,
  };
  const screen = editor.pageToScreen(point);
  return withContainerPoint(
    { shapeId: null, anchorX: point.x, anchorY: point.y, quote: "Canvas comment" },
    container,
    screen.x,
    screen.y,
  );
}
