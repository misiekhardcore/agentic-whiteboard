import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const styles = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8");

function block(selector: string): Map<string, string> {
  const start = styles.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block in the stylesheet`);

  const open = styles.indexOf("{", start);
  let depth = 0;
  let end = open;

  for (let index = open; index < styles.length; index += 1) {
    if (styles[index] === "{") depth += 1;
    if (styles[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }

  const declarations = new Map<string, string>();
  const body = styles.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, "");

  for (const line of body.split(";")) {
    const declaration = /^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (declaration?.[1] !== undefined && declaration[2] !== undefined) {
      declarations.set(declaration[1], declaration[2]);
    }
  }

  return declarations;
}

describe("the shell tokens", () => {
  it("holds the signed-in header at the v1 height", () => {
    expect(block(":root").get("--app-header-height")).toBe("3.625rem");
  });

  it("carries the v1 brand gradient in light and dark", () => {
    const light = block(":root");
    const dark = block(".dark");

    expect(light.get("--brand-ai-from")).toBe("#db7616");
    expect(light.get("--brand-ai-to")).toBe("#c02a8b");
    expect(dark.get("--brand-ai-from")).toBe("#ffab4d");
    expect(dark.get("--brand-ai-to")).toBe("#ff6cc0");
  });
});
