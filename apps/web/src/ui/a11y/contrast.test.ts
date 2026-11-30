import { describe, expect, it } from "vitest";

import { compositeOver, contrastRatio, parseColor, relativeLuminance } from "./contrast";

/**
 * The numbers here are the WCAG 2.x worked examples, not values this module
 * produced: black on white is 21:1, #767676 on white is the classic 4.54:1
 * boundary, and half-transparent black over white is #808080 at 3.95:1. If the
 * maths drifts, these literals are what disagree.
 */
describe("contrast", () => {
  it("parses the hex forms the design tokens use", () => {
    expect(parseColor("#000")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor("#FFFFFF")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("#1f4fa3")).toEqual({ r: 31, g: 79, b: 163, a: 1 });
    expect(parseColor("rgb(20 24 28 / 0.5)")).toEqual({ r: 20, g: 24, b: 28, a: 0.5 });
  });

  it("rejects a value it cannot turn into a colour", () => {
    expect(() => parseColor("not-a-colour")).toThrow(/colour/);
  });

  it("measures the WCAG known good ratios", () => {
    expect(contrastRatio(parseColor("#000000"), parseColor("#ffffff"))).toBeCloseTo(21, 2);
    expect(contrastRatio(parseColor("#767676"), parseColor("#ffffff"))).toBeCloseTo(4.54, 2);
    expect(contrastRatio(parseColor("#ffffff"), parseColor("#000000"))).toBeCloseTo(21, 2);
  });

  it("treats a luminance of zero as the dark end, not a divide by zero", () => {
    expect(relativeLuminance(parseColor("#000000"))).toBe(0);
    expect(relativeLuminance(parseColor("#ffffff"))).toBeCloseTo(1, 5);
  });

  it("blends a translucent text colour onto its background before measuring", () => {
    const blended = compositeOver(parseColor("rgb(0 0 0 / 0.5)"), parseColor("#ffffff"));

    expect(blended).toEqual({ r: 128, g: 128, b: 128, a: 1 });
    expect(contrastRatio(blended, parseColor("#ffffff"))).toBeCloseTo(3.95, 2);
  });
});
