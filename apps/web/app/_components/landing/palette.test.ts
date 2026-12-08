import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { compositeOver, contrastRatio, parseColor, type Rgba } from "@/src/ui/a11y/contrast";

const require = createRequire(import.meta.url);
const resolvedStyles = require.resolve("@konopskidev/ui/styles.css");
const stylesDirectory = dirname(
  resolvedStyles.startsWith("file:") ? fileURLToPath(resolvedStyles) : resolvedStyles,
);
const uiTokens = readFileSync(join(stylesDirectory, "tokens.css"), "utf8");
const appTokens = readFileSync(
  fileURLToPath(new URL("../../globals.css", import.meta.url)),
  "utf8",
);

type Theme = "light" | "dark";
type Token = string;

function block(source: string, selector: string): Map<string, string> {
  const start = source.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block in the stylesheet`);

  const open = source.indexOf("{", start);
  let depth = 0;
  let end = open;

  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }

  const declarations = new Map<string, string>();
  const body = source.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, "");

  for (const line of body.split(";")) {
    const declaration = /^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/.exec(line);
    const [, name, value] = declaration ?? [];
    if (name !== undefined && value !== undefined) declarations.set(name, value);
  }

  return declarations;
}

function palette(theme: Theme): Map<string, string> {
  const base = block(uiTokens, ":root");
  const overrides = theme === "dark" ? block(uiTokens, ".dark") : new Map<string, string>();
  const brand = block(appTokens, theme === "dark" ? ".dark" : ":root");
  const merged = new Map<string, string>();

  for (const [name, value] of [...base, ...overrides]) {
    if (name.startsWith("--brand-")) continue;
    merged.set(name, value);
  }

  for (const [name, value] of brand) {
    if (name.startsWith("--brand-")) merged.set(name, value);
  }

  return merged;
}

function resolve(tokens: Map<string, string>, name: Token): string {
  let value = tokens.get(name);
  if (value === undefined) throw new Error(`The palette has no ${name}`);

  for (let hops = 0; value.includes("var("); hops += 1) {
    if (hops > 10) throw new Error(`${name} is a var() cycle`);
    value = value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, reference: string) => {
      const next = tokens.get(reference);
      if (next === undefined) throw new Error(`The palette has no ${reference}`);
      return next;
    });
  }

  return value;
}

type Pair = {
  role: string;
  text: Token;
  background: Token;
  alpha?: number;
  min: number;
};

const PAIRS: readonly Pair[] = [
  { role: "body copy", text: "--foreground", background: "--background", min: 4.5 },
  { role: "muted copy", text: "--muted-foreground", background: "--background", min: 4.5 },
  { role: "plan card title", text: "--card-foreground", background: "--card", min: 4.5 },
  { role: "plan card rows", text: "--muted-foreground", background: "--card", min: 4.5 },
  { role: "plan card features", text: "--foreground", background: "--card", alpha: 0.9, min: 4.5 },
  { role: "footer links", text: "--foreground", background: "--background", alpha: 0.8, min: 4.5 },
  { role: "plan tabs", text: "--secondary-foreground", background: "--secondary", min: 4.5 },
  { role: "primary button", text: "--primary-foreground", background: "--primary", min: 4.5 },
  { role: "brand gradient start", text: "--brand-ai-from", background: "--background", min: 3 },
  { role: "brand gradient end", text: "--brand-ai-to", background: "--background", min: 3 },
  { role: "focus ring on background", text: "--ring", background: "--background", min: 3 },
  { role: "focus ring on card", text: "--ring", background: "--card", min: 3 },
];

function measure(tokens: Map<string, string>, pair: Pair): number {
  const background: Rgba = parseColor(resolve(tokens, pair.background));
  const declared = parseColor(resolve(tokens, pair.text));
  const text = compositeOver({ ...declared, a: pair.alpha ?? declared.a }, background);

  return contrastRatio(text, background);
}

describe.each<Theme>(["light", "dark"])("the landing page palette in %s", (theme) => {
  const tokens = palette(theme);

  it("reads a real palette, not an empty stylesheet", () => {
    expect(tokens.get("--background")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(tokens.get("--foreground")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(resolve(tokens, "--background")).not.toBe(
      resolve(palette(theme === "light" ? "dark" : "light"), "--background"),
    );
  });

  it("meets AA for every pair the page ships", () => {
    const failures = PAIRS.map((pair) => {
      const ratio = measure(tokens, pair);

      return { pair, ratio };
    })
      .filter(({ pair, ratio }) => ratio < pair.min)
      .map(
        ({ pair, ratio }) =>
          `${pair.role}: ${ratio.toFixed(2)}:1 < ${pair.min}:1 (${pair.text} on ${pair.background})`,
      );

    expect(failures).toEqual([]);
  });

  it("rejects a pair that is known to sit just below AA", () => {
    const ratio = contrastRatio(parseColor("#777777"), parseColor("#ffffff"));

    expect(ratio).toBeLessThan(4.5);
  });
});
