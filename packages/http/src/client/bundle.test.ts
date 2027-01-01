import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const clientEntry = fileURLToPath(new URL("./index.ts", import.meta.url));
const manifestUrl = new URL("../../package.json", import.meta.url);

describe("the @v2/http/client entry point", () => {
  it("builds a browser bundle with no server code or Node modules", async () => {
    const result = await build({
      entryPoints: [clientEntry],
      bundle: true,
      platform: "browser",
      format: "esm",
      write: false,
      metafile: true,
      logLevel: "silent",
    });

    const output = result.outputFiles.map((file) => file.text).join("\n");
    const inputs = Object.keys(result.metafile.inputs);

    expect(result.metafile.outputs).toBeDefined();
    expect(output).not.toMatch(/from\s+["']node:/);
    expect(output).not.toContain("authorizeServiceRequest");
    expect(output).not.toContain("timingSafeEqual");
    expect(output).not.toContain("createApp");
    expect(inputs.some((input) => input.includes("packages/http/src/app"))).toBe(false);
    expect(inputs.some((input) => input.includes("service-secret"))).toBe(false);
  });

  it("exports the app and client entry points in package.json", async () => {
    const manifest = JSON.parse(await readFile(manifestUrl, "utf8")) as {
      exports?: Record<string, string>;
    };

    expect(manifest.exports?.["./app"]).toBe("./src/app/index.ts");
    expect(manifest.exports?.["./client"]).toBe("./src/client/index.ts");
  });
});
