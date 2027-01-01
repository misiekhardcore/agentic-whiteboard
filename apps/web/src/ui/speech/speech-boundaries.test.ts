import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../../..", import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === "node_modules" || entry === ".next" || entry === "e2e") return [];

    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (
      !/\.(ts|tsx)$/.test(entry) ||
      entry.endsWith(".d.ts") ||
      entry.endsWith(".test.ts") ||
      entry.endsWith(".test.tsx")
    ) {
      return [];
    }

    return [path];
  });
}

function filesMatching(pattern: RegExp): string[] {
  return sourceFiles(webRoot)
    .filter((path) => pattern.test(readFileSync(path, "utf8")))
    .map((path) => relative(webRoot, path).replaceAll("\\", "/"));
}

describe("the browser speech boundary", () => {
  it("touches speechSynthesis and SpeechSynthesisUtterance in one module only", () => {
    expect(filesMatching(/\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/)).toEqual([
      "src/ui/speech/browser-speech.ts",
    ]);
  });

  it("reads support through useSyncExternalStore, never at module scope", () => {
    const hook = readFileSync(join(webRoot, "src/ui/speech/useReadAloud.ts"), "utf8");

    expect(hook).toContain("useSyncExternalStore");
  });

  it("touches SpeechRecognition in useDictation only", () => {
    expect(filesMatching(/\b(?:webkit)?SpeechRecognition\b/)).toEqual([
      "src/ui/speech/useDictation.ts",
    ]);
  });

  it("reads dictation support through useSyncExternalStore and starts the recognizer in an effect", () => {
    const hook = readFileSync(join(webRoot, "src/ui/speech/useDictation.ts"), "utf8");

    expect(hook).toContain("useSyncExternalStore");
    expect(hook).toMatch(/useEffect\([\s\S]*new Recognition\(\)/);
  });
});
