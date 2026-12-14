import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const SOURCE = import.meta.dirname;
const IMPORT = /from\s+["']([^"']+)["']/g;

const FILES = readdirSync(SOURCE)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => join(SOURCE, name));

function read(file: string): string {
  return readFileSync(file, "utf8");
}

describe("@v2/secrets", () => {
  it("imports nothing but node:crypto", () => {
    const specifiers = FILES.flatMap((file) =>
      [...read(file).matchAll(IMPORT)].map((match) => match[1] ?? ""),
    );

    expect(
      specifiers.filter((specifier) => specifier !== "node:crypto" && !specifier.startsWith("./")),
    ).toEqual([]);
  });

  it("never reads the environment", () => {
    expect(FILES.filter((file) => read(file).includes("process.env"))).toEqual([]);
  });

  it("declares no dependency", () => {
    const manifest = JSON.parse(read(join(SOURCE, "../package.json"))) as {
      dependencies?: Record<string, string>;
    };

    expect(manifest.dependencies ?? {}).toEqual({});
  });
});
