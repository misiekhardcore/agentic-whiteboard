import type { CanvasContent } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { renderCanvasSvg } from "./render-canvas";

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
      richText: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Start here" }] }],
      },
    }),
    shape("note", "note", 260, 20, {
      color: "yellow",
      richText: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Remember this" }] }],
      },
    }),
    shape("label", "text", 40, 180, {
      w: 220,
      color: "black",
      richText: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hello board" }] }],
      },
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

async function svgOf(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

describe("the canvas SVG renderer", () => {
  it("renders the stored shapes with tldraw's own SVG", async () => {
    const svg = await svgOf(
      await renderCanvasSvg({
        title: "Product brief",
        archived: false,
        canvas,
      }),
    );

    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain('class="tl-container');
    expect(svg).toContain('data-color-mode="light"');
    expect(svg).toContain("<foreignObject");
    expect(svg).toContain("@font-face");
    expect(svg).toContain('font-family: "tldraw_draw"');
    expect(svg).toContain("note-shadow-");
    expect(svg).toContain("Product brief");
    expect(svg).toContain("Canvas");
    expect(svg).toContain("Start here");
    expect(svg).toContain("Remember this");
    expect(svg).toContain("Hello board");
  }, 30_000);

  it("names the archived state in the exported SVG", async () => {
    const svg = await svgOf(
      await renderCanvasSvg({
        title: "Old board",
        archived: true,
        canvas,
      }),
    );

    expect(svg).toContain("Old board");
    expect(svg).toContain("Archived — read-only copy");
  }, 30_000);

  it("still makes a titled SVG for an empty canvas", async () => {
    const svg = await svgOf(
      await renderCanvasSvg({
        title: "Empty board",
        archived: false,
        canvas: { shapes: [], bindings: [] },
      }),
    );

    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain("Empty board");
    expect(svg).not.toContain('class="tl-container');
  }, 30_000);

  it("uses stored arrow bindings when tldraw draws the snapshot", async () => {
    const bound: CanvasContent = {
      shapes: [
        shape("box", "geo", 10, 20, {
          w: 160,
          h: 80,
          geo: "rectangle",
          color: "blue",
          richText: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Box label" }] }],
          },
        }),
        shape("link", "arrow", 200, 60, {
          color: "black",
          start: { x: 0, y: 0 },
          end: { x: 80, y: 0 },
        }),
      ],
      bindings: [
        {
          id: "binding:link-start",
          typeName: "binding",
          type: "arrow",
          fromId: "shape:link",
          toId: "shape:box",
          meta: {},
          props: { terminal: "start" },
        },
      ],
    };

    const svg = await svgOf(
      await renderCanvasSvg({
        title: "Bound board",
        archived: false,
        canvas: bound,
      }),
    );

    expect(svg).toContain('class="tl-container');
    expect(svg).toContain("Box label");
    expect(svg).toContain("<path");
  }, 30_000);

  it("reserves enough width for auto-sized handwritten text", async () => {
    const labeled: CanvasContent = {
      shapes: [
        shape("label", "text", 0, 0, {
          color: "black",
          richText: {
            type: "doc",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Canvas SVG sample" }] },
            ],
          },
        }),
      ],
      bindings: [],
    };

    const svg = await svgOf(
      await renderCanvasSvg({ title: "Labeled board", archived: false, canvas: labeled }),
    );
    const width =
      /<foreignObject[^>]*width="([0-9.]+)"[^>]*>[^<]*<div[^>]*>.*?Canvas SVG sample/.exec(
        svg,
      )?.[1];

    expect(width).toBeDefined();
    expect(Number(width)).toBeGreaterThan(250);
  }, 30_000);

  it("produces the same file bytes for unchanged shapes", async () => {
    const input = {
      title: "Product brief",
      archived: false,
      canvas,
    };

    const first = await svgOf(await renderCanvasSvg(input));
    const second = await svgOf(await renderCanvasSvg(input));

    expect(second).toBe(first);
  }, 30_000);
});
