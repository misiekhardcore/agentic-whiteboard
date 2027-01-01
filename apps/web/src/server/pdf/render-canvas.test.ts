import type { CanvasContent } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { inspectPdf, pdfBytes } from "./pdf-test-helpers";
import { renderCanvasPdf } from "./render-canvas";

function shape(
  id: string,
  type: string,
  x: number,
  y: number,
  props: CanvasContent["shapes"][number]["props"],
): CanvasContent["shapes"][number] {
  return {
    id: `shape:${id}`,
    typeName: "shape",
    type,
    x,
    y,
    rotation: 0,
    index: "a1",
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props,
  };
}

const canvas: CanvasContent = {
  shapes: [
    shape("start", "geo", 10, 20, {
      w: 160,
      h: 80,
      geo: "rectangle",
      color: "blue",
      richText: { content: [{ content: [{ text: "Start here" }] }] },
    }),
    shape("note", "note", 260, 20, {
      color: "yellow",
      richText: { content: [{ content: [{ text: "Remember this" }] }] },
    }),
    shape("label", "text", 40, 180, {
      w: 220,
      color: "black",
      richText: { content: [{ content: [{ text: "Hello board" }] }] },
    }),
    shape("arrow", "arrow", 180, 60, {
      color: "black",
      start: { x: 0, y: 0 },
      end: { x: 70, y: 0 },
    }),
    shape("line", "line", 20, 260, {
      color: "black",
      points: {
        0: { x: 0, y: 0 },
        1: { x: 80, y: 20 },
        2: { x: 160, y: 0 },
      },
    }),
    shape("draw", "draw", 240, 260, {
      color: "red",
      segments: [
        {
          points: [
            { x: 0, y: 0 },
            { x: 40, y: 20 },
          ],
        },
      ],
    }),
  ],
  bindings: [],
};

describe("the canvas PDF renderer", () => {
  it("renders the stored shapes with their labels on one page", async () => {
    const bytes = await pdfBytes(
      renderCanvasPdf({
        title: "Product brief",
        archived: false,
        canvas,
        loadImage: () => Promise.resolve(null),
      }),
    );
    const inspected = await inspectPdf(bytes);
    const text = inspected.pageTexts.join(" ");

    expect(inspected.pages).toBe(1);
    expect(text).toContain("Product brief");
    expect(text).toContain("Start here");
    expect(text).toContain("Remember this");
    expect(text).toContain("Hello board");
    expect(inspected.operatorCounts[0] ?? 0).toBeGreaterThan(30);
  });

  it("draws no document text on the canvas page", async () => {
    const bytes = await pdfBytes(
      renderCanvasPdf({
        title: "Product brief",
        archived: false,
        canvas,
        loadImage: () => Promise.resolve(null),
      }),
    );
    const text = (await inspectPdf(bytes)).pageTexts.join(" ");

    expect(text).not.toContain("Secret document text");
  });

  it("names the archived state on the canvas page", async () => {
    const bytes = await pdfBytes(
      renderCanvasPdf({
        title: "Old board",
        archived: true,
        canvas,
        loadImage: () => Promise.resolve(null),
      }),
    );

    expect((await inspectPdf(bytes)).pageTexts.join(" ")).toContain("Archived");
  });

  it("still makes one page for an empty canvas", async () => {
    const bytes = await pdfBytes(
      renderCanvasPdf({
        title: "Empty board",
        archived: false,
        canvas: { shapes: [], bindings: [] },
        loadImage: () => Promise.resolve(null),
      }),
    );
    const inspected = await inspectPdf(bytes);

    expect(inspected.pages).toBe(1);
    expect(inspected.pageTexts[0]).toContain("Empty board");
  });

  it("makes the same page content for unchanged shapes", async () => {
    const input = {
      title: "Product brief",
      archived: false,
      canvas,
      loadImage: () => Promise.resolve(null),
    };

    const first = await inspectPdf(await pdfBytes(renderCanvasPdf(input)));
    const second = await inspectPdf(await pdfBytes(renderCanvasPdf(input)));

    expect(second.pageTexts).toEqual(first.pageTexts);
    expect(second.operatorCounts).toEqual(first.operatorCounts);
  });
});
