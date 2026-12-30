import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import {
  canvasAnchorOf,
  createDocAnchor,
  documentAnchorOf,
  normalizeShapeId,
  resolveCanvasAnchor,
  resolveDocAnchor,
} from "./anchors";

function makeDoc(text: string): Y.Doc {
  const doc = new Y.Doc();
  const block = new Y.XmlElement("paragraph");
  block.setAttribute("blockId", "block-1");
  const textNode = new Y.XmlText();
  textNode.insert(0, text);
  block.insert(0, [textNode]);
  doc.getXmlFragment("default").insert(0, [block]);
  return doc;
}

describe("document anchors", () => {
  it("resolves a stored anchor to its positions and quote", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    expect(anchor).toMatchObject({ surface: "document", blockId: "block-1" });
    expect(resolveDocAnchor(doc, anchor)).toEqual({
      state: "live",
      from: 4,
      to: 14,
      quote: "onboarding",
    });
  });

  it("keeps the quote when text is inserted before the anchor", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    const block = doc.getXmlFragment("default").get(0) as Y.XmlElement;
    const textNode = block.get(0) as Y.XmlText;
    textNode.insert(0, "Draft: ");
    expect(resolveDocAnchor(doc, anchor)).toEqual({
      state: "live",
      from: 11,
      to: 21,
      quote: "onboarding",
    });
  });

  it("marks an anchor outdated when its block is missing", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    doc.getXmlFragment("default").delete(0, 1);
    expect(resolveDocAnchor(doc, anchor)).toEqual({ state: "outdated", reason: "block-missing" });
  });

  it("marks a block with no text child outdated", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    const block = doc.getXmlFragment("default").get(0) as Y.XmlElement;
    block.delete(0, 1);
    expect(resolveDocAnchor(doc, anchor)).toEqual({ state: "outdated", reason: "block-missing" });
  });

  it("marks an anchor outdated when its range becomes empty", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    const block = doc.getXmlFragment("default").get(0) as Y.XmlElement;
    const textNode = block.get(0) as Y.XmlText;
    textNode.delete(4, 10);
    expect(resolveDocAnchor(doc, anchor)).toEqual({ state: "outdated", reason: "range-empty" });
  });

  it("marks an anchor outdated when its position is outside the block", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const other = new Y.XmlElement("paragraph");
    other.setAttribute("blockId", "block-2");
    const otherText = new Y.XmlText();
    otherText.insert(0, "Other");
    other.insert(0, [otherText]);
    doc.getXmlFragment("default").insert(1, [other]);
    const anchor = createDocAnchor(doc, { blockId: "block-2", from: 0, to: 5 });
    expect(resolveDocAnchor(doc, { ...anchor, blockId: "block-1" })).toEqual({
      state: "outdated",
      reason: "position-outside-block",
    });
  });

  it("marks an anchor outdated when its relative position points elsewhere", () => {
    const doc = makeDoc("The onboarding checklist ships.");
    const anchor = createDocAnchor(doc, { blockId: "block-1", from: 4, to: 14 });
    const foreign = new Y.Doc();
    const moved = {
      ...anchor,
      start: Buffer.from(
        Y.encodeRelativePosition(
          Y.createRelativePositionFromTypeIndex(foreign.getXmlFragment("default"), 0),
        ),
      ).toString("base64"),
    };
    expect(resolveDocAnchor(doc, moved)).toEqual({
      state: "outdated",
      reason: "position-outside-block",
    });
  });

  it("returns null when a thread lacks a complete document anchor", () => {
    expect(documentAnchorOf({ blockId: null, anchorStart: "a", anchorEnd: "b" })).toBeNull();
    expect(documentAnchorOf({ blockId: "block-1", anchorStart: null, anchorEnd: "b" })).toBeNull();
    expect(documentAnchorOf({ blockId: "block-1", anchorStart: "a", anchorEnd: null })).toBeNull();
    expect(documentAnchorOf({ blockId: "block-1", anchorStart: "a", anchorEnd: "b" })).toEqual({
      surface: "document",
      blockId: "block-1",
      start: "a",
      end: "b",
    });
  });
});

describe("canvas anchors", () => {
  it("strips the tldraw shape prefix", () => {
    expect(normalizeShapeId("shape:rect-1")).toBe("rect-1");
    expect(normalizeShapeId("rect-1")).toBe("rect-1");
  });

  it("keeps a free canvas point in page coordinates", () => {
    const anchor = canvasAnchorOf({ shapeId: null, anchorX: 12, anchorY: 34 });
    expect(anchor).toEqual({ surface: "canvas", shapeId: null, anchorX: 12, anchorY: 34 });
    if (anchor === null) throw new Error("the point anchor is missing");
    expect(resolveCanvasAnchor([], anchor)).toEqual({ state: "live", x: 12, y: 34 });
  });

  it("normalizes a stored shape id", () => {
    const anchor = canvasAnchorOf({
      shapeId: "shape:rect-1",
      anchorX: 0.5,
      anchorY: 0.25,
    });
    expect(anchor).toEqual({ surface: "canvas", shapeId: "rect-1", anchorX: 0.5, anchorY: 0.25 });
  });

  it("returns null when a thread lacks canvas coordinates", () => {
    expect(canvasAnchorOf({ shapeId: "rect-1", anchorX: null, anchorY: 2 })).toBeNull();
    expect(canvasAnchorOf({ shapeId: "rect-1", anchorX: 1, anchorY: null })).toBeNull();
  });

  it("resolves a shape anchor to a page point", () => {
    const shapes = [{ id: "shape:rect-1", x: 100, y: 200, w: 80, h: 40 }];
    const anchor = { surface: "canvas" as const, shapeId: "rect-1", anchorX: 0.5, anchorY: 0.25 };
    expect(resolveCanvasAnchor(shapes, anchor)).toEqual({ state: "live", x: 140, y: 210 });
  });

  it("marks an anchor outdated when its shape is missing", () => {
    const anchor = { surface: "canvas" as const, shapeId: "rect-2", anchorX: 0.5, anchorY: 0.5 };
    expect(resolveCanvasAnchor([], anchor)).toEqual({ state: "outdated", reason: "shape-missing" });
  });
});
