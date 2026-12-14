import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const SOURCE = import.meta.dirname;

const IMPORT_SPECIFIER =
  /(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return entry.endsWith(".ts") && !entry.endsWith(".test.ts") ? [path] : [];
  });
}

function importsIn(source: string): string[] {
  return [...source.matchAll(IMPORT_SPECIFIER)].flatMap((match) => match[1] ?? match[2] ?? []);
}

describe("@v2/secrets", () => {
  it("imports nothing but node:crypto", () => {
    const files = sourceFiles(SOURCE);
    expect(files.length).toBeGreaterThan(0);

    const offenders = files.flatMap((file) =>
      importsIn(readFileSync(file, "utf8"))
        .filter((specifier) => specifier !== "node:crypto" && !specifier.startsWith("."))
        .map((specifier) => `${relative(SOURCE, file)}: ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("never reads the environment", () => {
    const offenders = sourceFiles(SOURCE).filter((file) =>
      readFileSync(file, "utf8").includes("process.env"),
    );

    expect(offenders).toEqual([]);
  });

  it("declares no dependency", () => {
    const manifest = JSON.parse(readFileSync(join(SOURCE, "../package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };

    expect(manifest.dependencies ?? {}).toEqual({});
  });
});
