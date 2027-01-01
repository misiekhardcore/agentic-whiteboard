import type { PdfCanvasInput } from "@v2/capabilities";
import { sortCanvasShapes } from "@v2/contracts";
import type { CanvasContent, CanvasShape } from "@v2/contracts";

import {
  boundArrowPoints,
  boundsOf,
  colorOf,
  extentOf,
  labelOf,
  pointsOf,
  shapeCenter,
  sizeOf,
  stringProp,
} from "./canvas-geometry";
import type { Box, Point } from "./canvas-geometry";
import { INK, MUTED } from "./document-inline";
import { renderPdf } from "./pdf-stream";
import type { PdfDoc } from "./pdf-stream";

const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
const MARGIN = 36;

type Mapper = {
  x: (value: number) => number;
  y: (value: number) => number;
  scale: number;
};

type DrawContext = {
  doc: PdfDoc;
  map: Mapper;
  byId: ReadonlyMap<string, CanvasShape>;
  input: PdfCanvasInput;
};

function mapperFor(box: Box, top: number): Mapper {
  const areaWidth = PAGE_WIDTH - MARGIN * 2;
  const areaHeight = PAGE_HEIGHT - MARGIN - top;
  const width = Math.max(1, box.maxX - box.minX);
  const height = Math.max(1, box.maxY - box.minY);
  const scale = Math.min(areaWidth / width, areaHeight / height, 3);
  const offsetX = MARGIN + (areaWidth - width * scale) / 2;
  const offsetY = top + (areaHeight - height * scale) / 2;

  return {
    scale,
    x: (value: number) => offsetX + (value - box.minX) * scale,
    y: (value: number) => offsetY + (value - box.minY) * scale,
  };
}

function drawLabel(
  doc: PdfDoc,
  text: string,
  x: number,
  y: number,
  width: number,
  options: { align?: "left" | "center"; size: number; color: string },
): void {
  if (text.length === 0) return;
  doc
    .font("Helvetica")
    .fontSize(options.size)
    .fillColor(options.color)
    .text(text, x, y, { width, align: options.align ?? "left", lineGap: 1 });
}

function drawGeo(
  context: DrawContext,
  shape: CanvasShape,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const { doc } = context;
  const color = colorOf(stringProp(shape.props, "color"));
  const geo = stringProp(shape.props, "geo") ?? "rectangle";
  const fill = stringProp(shape.props, "fill");

  doc.lineWidth(2).strokeColor(color);
  if (geo === "ellipse" || geo === "oval") {
    doc.ellipse(x + w / 2, y + h / 2, w / 2, h / 2);
  } else if (geo === "triangle") {
    doc
      .moveTo(x + w / 2, y)
      .lineTo(x + w, y + h)
      .lineTo(x, y + h)
      .closePath();
  } else if (geo === "diamond") {
    doc
      .moveTo(x + w / 2, y)
      .lineTo(x + w, y + h / 2)
      .lineTo(x + w / 2, y + h)
      .lineTo(x, y + h / 2)
      .closePath();
  } else if (geo === "star") {
    for (let point = 0; point < 10; point++) {
      const radius = point % 2 === 0 ? 1 : 0.45;
      const angle = (Math.PI / 5) * point - Math.PI / 2;
      const px = x + w / 2 + Math.cos(angle) * (w / 2) * radius;
      const py = y + h / 2 + Math.sin(angle) * (h / 2) * radius;
      if (point === 0) doc.moveTo(px, py);
      else doc.lineTo(px, py);
    }
    doc.closePath();
  } else {
    doc.rect(x, y, w, h);
  }

  if (fill !== null && fill !== "none") {
    doc.fillOpacity(0.25).fillColor(color).fillAndStroke();
    doc.fillOpacity(1);
  } else {
    doc.stroke();
  }

  const label = labelOf(shape);
  const size = Math.max(9, Math.min(15, 13 * context.map.scale));
  drawLabel(doc, label, x + 5, y + Math.max(5, h / 2 - size), Math.max(10, w - 10), {
    align: "center",
    size,
    color: INK,
  });
}

function drawNote(
  context: DrawContext,
  shape: CanvasShape,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const { doc } = context;
  const color = colorOf(stringProp(shape.props, "color") ?? "yellow");
  doc.roundedRect(x, y, w, h, 6).fillOpacity(0.22).fillAndStroke(color, color);
  doc.fillOpacity(1).lineWidth(1.5).strokeColor(color);
  const label = labelOf(shape);
  const size = Math.max(9, Math.min(14, 12 * context.map.scale));
  drawLabel(doc, label, x + 10, y + 10, Math.max(10, w - 20), { size, color: INK });
}

function drawText(context: DrawContext, shape: CanvasShape, x: number, y: number, w: number): void {
  const color = colorOf(stringProp(shape.props, "color"));
  const size = Math.max(9, Math.min(20, 14 * context.map.scale));
  drawLabel(context.doc, labelOf(shape), x, y, Math.max(20, w), { size, color });
}

function drawArrow(context: DrawContext, shape: CanvasShape): void {
  const { doc } = context;
  const points = boundArrowPoints(shape, context.byId, context.input.canvas.bindings);
  const start = { x: context.map.x(points.start.x), y: context.map.y(points.start.y) };
  const end = { x: context.map.x(points.end.x), y: context.map.y(points.end.y) };
  const color = colorOf(stringProp(shape.props, "color"));
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const head = Math.max(8, 8 * context.map.scale);

  doc.moveTo(start.x, start.y).lineTo(end.x, end.y).lineWidth(2).strokeColor(color).stroke();
  doc
    .moveTo(end.x, end.y)
    .lineTo(
      end.x - head * Math.cos(angle - Math.PI / 6),
      end.y - head * Math.sin(angle - Math.PI / 6),
    )
    .lineTo(
      end.x - head * Math.cos(angle + Math.PI / 6),
      end.y - head * Math.sin(angle + Math.PI / 6),
    )
    .closePath()
    .fill(color);
}

function drawPath(context: DrawContext, shape: CanvasShape, segments: readonly Point[][]): void {
  const { doc } = context;
  const color = colorOf(stringProp(shape.props, "color"));
  doc.lineWidth(shape.type === "draw" ? 2.5 : 2).strokeColor(color);

  for (const segment of segments) {
    if (segment.length === 0) continue;
    segment.forEach((point, index) => {
      const px = context.map.x(shape.x + point.x);
      const py = context.map.y(shape.y + point.y);
      if (index === 0) doc.moveTo(px, py);
      else doc.lineTo(px, py);
    });
    doc.stroke();
  }
}

function drawSegments(context: DrawContext, shape: CanvasShape): void {
  if (shape.type === "line") {
    drawPath(context, shape, [pointsOf(shape.props.points)]);
    return;
  }
  const segments = shape.props.segments;
  if (!Array.isArray(segments)) return;
  drawPath(
    context,
    shape,
    segments.map((segment) =>
      typeof segment === "object" && segment !== null && "points" in segment
        ? pointsOf(segment.points)
        : [],
    ),
  );
}

async function drawImage(
  context: DrawContext,
  shape: CanvasShape,
  x: number,
  y: number,
): Promise<void> {
  const { doc } = context;
  const size = sizeOf(shape);
  const w = size.w * context.map.scale;
  const h = size.h * context.map.scale;
  const src = stringProp(shape.props, "src");
  const mediaId =
    stringProp(shape.props, "mediaId") ?? src?.match(/\/api\/media\/([^/?#]+)/)?.[1] ?? null;
  const image =
    mediaId === null
      ? null
      : await context.input.loadImage(decodeURIComponent(mediaId)).catch(() => null);

  if (image === null) {
    doc.rect(x, y, w, h).dash(3, { space: 3 }).lineWidth(1).strokeColor(MUTED).stroke().undash();
    return;
  }

  try {
    doc.image(Buffer.from(image.bytes), x, y, { fit: [w, h] });
  } catch {
    doc.rect(x, y, w, h).lineWidth(1).strokeColor(MUTED).stroke();
  }
}

async function drawShape(context: DrawContext, shape: CanvasShape): Promise<void> {
  const { doc, map } = context;
  const x = map.x(shape.x);
  const y = map.y(shape.y);
  const size = sizeOf(shape);
  const w = size.w * map.scale;
  const h = size.h * map.scale;
  const center = shapeCenter(shape);

  doc.save();
  if (shape.rotation !== 0) {
    doc.rotate(shape.rotation, { origin: [map.x(center.x), map.y(center.y)] });
  }

  if (shape.type === "geo") drawGeo(context, shape, x, y, w, h);
  else if (shape.type === "note") drawNote(context, shape, x, y, w, h);
  else if (shape.type === "text") drawText(context, shape, x, y, w);
  else if (shape.type === "arrow") drawArrow(context, shape);
  else if (shape.type === "line" || shape.type === "draw") drawSegments(context, shape);
  else if (shape.type === "image") await drawImage(context, shape, x, y);

  doc.restore();
}

function drawHeader(doc: PdfDoc, input: PdfCanvasInput, top: number): number {
  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor(INK)
    .text(input.title, MARGIN, 22, { width: 400 });
  let cursor = 44;
  if (input.archived) {
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .fillColor("#b42318")
      .text("Archived — read-only copy", MARGIN, cursor);
    cursor += 14;
  }
  doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("Canvas", MARGIN, cursor);
  return Math.max(top, cursor + 16);
}

export function renderCanvasPdf(input: PdfCanvasInput): ReadableStream<Uint8Array> {
  const content: CanvasContent = input.canvas;

  return renderPdf(
    {
      size: [PAGE_WIDTH, PAGE_HEIGHT],
      margin: MARGIN,
      bufferPages: false,
      info: { Title: input.title },
    },
    async (doc, checkpoint) => {
      const top = drawHeader(doc, input, 56);
      const box = boundsOf(content);
      if (box === null) return;

      const map = mapperFor(box, top);
      const byId = new Map(content.shapes.map((shape) => [shape.id, shape]));
      const context: DrawContext = { doc, map, byId, input };

      for (const shape of sortCanvasShapes(content.shapes)) {
        await drawShape(context, shape);
        if (!(await checkpoint())) return;
      }

      const extents = content.shapes.map(extentOf);
      if (extents.length === 0) return;
      doc.x = MARGIN;
    },
  );
}
