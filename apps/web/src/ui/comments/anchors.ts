import * as Y from "yjs";

const DOC_FIELD = "default";

function docFragment(doc: Y.Doc): Y.XmlFragment {
  return doc.getXmlFragment(DOC_FIELD);
}

function findBlock(doc: Y.Doc, blockId: string): Y.XmlElement | null {
  for (const node of docFragment(doc).toArray()) {
    if (node instanceof Y.XmlElement && node.getAttribute("blockId") === blockId) {
      return node;
    }
  }
  return null;
}

function textNodeOf(block: Y.XmlElement): Y.XmlText | null {
  const child = block.get(0);
  return child instanceof Y.XmlText ? child : null;
}

function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function decodeBase64(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"));
}

export type DocAnchorInput = { blockId: string; from: number; to: number };
export type DocAnchorStored = { surface: "document"; blockId: string; start: string; end: string };

export function createDocAnchor(doc: Y.Doc, input: DocAnchorInput): DocAnchorStored {
  const block = findBlock(doc, input.blockId);
  if (block === null) throw new Error(`Block ${input.blockId} is missing.`);
  const textNode = textNodeOf(block);
  if (textNode === null) throw new Error(`Block ${input.blockId} has no text.`);
  const start = Y.createRelativePositionFromTypeIndex(textNode, input.from, 0);
  const end = Y.createRelativePositionFromTypeIndex(textNode, input.to, 0);
  return {
    surface: "document",
    blockId: input.blockId,
    start: encodeBase64(Y.encodeRelativePosition(start)),
    end: encodeBase64(Y.encodeRelativePosition(end)),
  };
}

export type DocAnchorResolution =
  | { state: "live"; from: number; to: number; quote: string }
  | { state: "outdated"; reason: string };

export function resolveDocAnchor(doc: Y.Doc, anchor: DocAnchorStored): DocAnchorResolution {
  const block = findBlock(doc, anchor.blockId);
  if (block === null) return { state: "outdated", reason: "block-missing" };
  const textNode = textNodeOf(block);
  if (textNode === null) return { state: "outdated", reason: "block-missing" };

  const start = Y.createAbsolutePositionFromRelativePosition(
    Y.decodeRelativePosition(decodeBase64(anchor.start)),
    doc,
  );
  const end = Y.createAbsolutePositionFromRelativePosition(
    Y.decodeRelativePosition(decodeBase64(anchor.end)),
    doc,
  );

  if (start === null || end === null) return { state: "outdated", reason: "position-missing" };
  if (start.type !== textNode || end.type !== textNode) {
    return { state: "outdated", reason: "position-outside-block" };
  }

  const text = String(textNode.toString());
  const startIndex = (start as { index: number }).index;
  const endIndex = (end as { index: number }).index;
  const from = Math.min(startIndex, endIndex);
  const to = Math.max(startIndex, endIndex);
  const quote = text.slice(from, to);
  if (quote.length === 0) return { state: "outdated", reason: "range-empty" };
  return { state: "live", from, to, quote };
}

export type CanvasShape = { id: string; x: number; y: number; w: number; h: number };
export type CanvasAnchorStored = {
  surface: "canvas";
  shapeId: string | null;
  anchorX: number;
  anchorY: number;
};

export function normalizeShapeId(shapeId: string): string {
  return shapeId.startsWith("shape:") ? shapeId.slice("shape:".length) : shapeId;
}

export function documentAnchorOf(thread: {
  blockId: string | null;
  anchorStart: string | null;
  anchorEnd: string | null;
}): DocAnchorStored | null {
  if (thread.blockId === null || thread.anchorStart === null || thread.anchorEnd === null) {
    return null;
  }
  return {
    surface: "document",
    blockId: thread.blockId,
    start: thread.anchorStart,
    end: thread.anchorEnd,
  };
}

export function canvasAnchorOf(thread: {
  shapeId: string | null;
  anchorX: number | null;
  anchorY: number | null;
}): CanvasAnchorStored | null {
  if (thread.anchorX === null || thread.anchorY === null) return null;
  return {
    surface: "canvas",
    shapeId: thread.shapeId === null ? null : normalizeShapeId(thread.shapeId),
    anchorX: thread.anchorX,
    anchorY: thread.anchorY,
  };
}
export type CanvasAnchorResolution =
  { state: "live"; x: number; y: number } | { state: "outdated"; reason: string };

export function resolveCanvasAnchor(
  shapes: readonly CanvasShape[],
  anchor: CanvasAnchorStored,
): CanvasAnchorResolution {
  if (anchor.shapeId === null) {
    return { state: "live", x: anchor.anchorX, y: anchor.anchorY };
  }
  const shapeId = normalizeShapeId(anchor.shapeId);
  const shape = shapes.find((candidate) => normalizeShapeId(candidate.id) === shapeId);
  if (shape === undefined) return { state: "outdated", reason: "shape-missing" };
  return {
    state: "live",
    x: shape.x + anchor.anchorX * shape.w,
    y: shape.y + anchor.anchorY * shape.h,
  };
}
