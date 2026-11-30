/**
 * WCAG 2.x contrast maths, kept to the parts a colour token needs.
 *
 * The accessibility audit reads the real palette out of the stylesheets and
 * feeds it through here; nothing in this module knows about tokens, themes or
 * components, so it can be checked against the published worked examples.
 */

export type Rgba = { r: number; g: number; b: number; a: number };

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(([^)]+)\)$/i;

function channel(value: number): number {
  return Math.min(255, Math.max(0, value));
}

/** `#rgb`, `#rrggbb`, `rgb(r g b)`, `rgb(r, g, b)`, both with an optional alpha. */
export function parseColor(value: string): Rgba {
  const text = value.trim();

  const hex = HEX.exec(text);
  if (hex !== null) {
    const digits = hex[1] ?? "";
    const pair = (index: number) =>
      digits.length === 3
        ? parseInt(digits.charAt(index).repeat(2), 16)
        : parseInt(digits.slice(index * 2, index * 2 + 2), 16);

    return { r: pair(0), g: pair(1), b: pair(2), a: 1 };
  }

  const rgb = RGB.exec(text);
  if (rgb !== null) {
    const [channels = "", alpha] = (rgb[1] ?? "").split("/");
    const parts = channels
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [r, g, b] = parts;

    if (
      parts.length === 3 &&
      r !== undefined &&
      g !== undefined &&
      b !== undefined &&
      parts.every(Number.isFinite)
    ) {
      const a = alpha === undefined ? 1 : Number(alpha.trim());

      if (Number.isFinite(a)) {
        return {
          r: channel(r),
          g: channel(g),
          b: channel(b),
          a: Math.min(1, Math.max(0, a)),
        };
      }
    }
  }

  throw new Error(`Not a colour this audit can read: ${value}`);
}

function linear(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance as WCAG defines it; `alpha` is ignored, blend first. */
export function relativeLuminance(color: Rgba): number {
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/** The translucent foreground laid over an opaque background, as rendered. */
export function compositeOver(over: Rgba, under: Rgba): Rgba {
  const mix = (front: number, back: number) => Math.round(front * over.a + back * (1 - over.a));

  return {
    r: mix(over.r, under.r),
    g: mix(over.g, under.g),
    b: mix(over.b, under.b),
    a: 1,
  };
}

/** The WCAG contrast ratio, 1 for identical colours and 21 for black on white. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const luminances = [relativeLuminance(a), relativeLuminance(b)];
  const light = Math.max(...luminances);
  const dark = Math.min(...luminances);

  return (light + 0.05) / (dark + 0.05);
}
