import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "../../../app");

const SELF_AUTHENTICATED = [
  "api/auth/[...all]/route.ts",
  "(auth)/actions.ts",
  "(app)/actions.ts",
  "api/billing/webhook/route.ts",
];

function guardedFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return guardedFiles(path);
    return entry === "route.ts" || entry === "actions.ts" ? [path] : [];
  });
}

function callsRequireActor(source: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  return /\brequireActor\s*\(/.test(code);
}

describe("the route table", () => {
  it("resolves every handler's actor through requireActor", () => {
    const files = guardedFiles(APP);

    expect(files.length).toBeGreaterThan(0);

    const offenders = files
      .map((file) => relative(APP, file))
      .filter((file) => !file.startsWith("api/"))
      .filter((file) => !SELF_AUTHENTICATED.includes(file))
      .filter((file) => !callsRequireActor(readFileSync(join(APP, file), "utf8")));

    expect(offenders).toEqual([]);
  });
});
