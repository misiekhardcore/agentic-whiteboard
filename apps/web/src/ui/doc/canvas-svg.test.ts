import { describe, expect, it } from "vitest";

import { composeCanvasSvg } from "./canvas-svg";

const tldrawSvg = '<svg class="tl-container"><text>Start here</text></svg>';

describe("the canvas SVG composer", () => {
  it("wraps tldraw's SVG in a titled canvas file", () => {
    const svg = composeCanvasSvg({
      title: "Product brief",
      archived: false,
      canvas: { svg: tldrawSvg, width: 320.4, height: 180.2 },
    });

    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain("Product brief");
    expect(svg).toContain("Canvas");
    expect(svg).toContain('class="tl-container"');
    expect(svg).toContain('width="369"');
    expect(svg).toContain('height="265"');
  });

  it("names the archived state and escapes the title", () => {
    const svg = composeCanvasSvg({
      title: "Plan <A> & B",
      archived: true,
      canvas: { svg: tldrawSvg, width: 200, height: 100 },
    });

    expect(svg).toContain("Plan &lt;A&gt; &amp; B");
    expect(svg).toContain("Archived — read-only copy");
  });

  it("still makes a titled SVG for an empty canvas", () => {
    const svg = composeCanvasSvg({ title: "Empty board", archived: false, canvas: null });

    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain("Empty board");
    expect(svg).toContain("<rect");
    expect(svg).not.toContain('class="tl-container');
  });

  it("normalizes tldraw's per-export id prefixes", () => {
    const svg = composeCanvasSvg({
      title: "Repeatable",
      archived: false,
      canvas: {
        svg: '<svg><g id="export_a1b2_R_9x8y_"></g><g id="export_c3d4_R_7z6w_"></g></svg>',
        width: 100,
        height: 50,
      },
    });

    expect(svg).toContain('id="export_"');
    expect(svg).not.toContain("R_9x8y_");
    expect(svg).not.toContain("R_7z6w_");
  });
});
