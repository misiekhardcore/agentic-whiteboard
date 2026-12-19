import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { loadPackages, readText } from "@v2/config/workspace";

describe("the workspace tooling", () => {
  it("makes every package extend the shared TypeScript base", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/config") continue;
      const tsconfig = JSON.parse(await readText(join(pkg.directory, "tsconfig.json"))) as {
        extends?: string;
      };

      expect(tsconfig.extends, `${pkg.name} tsconfig`).toMatch(
        /^(?:@v2\/config\/tsconfig\.base\.json|\.\.\/\.\.\/packages\/config\/tsconfig\.base\.json)$/,
      );
    }
  });

  it("makes every package use the shared ESLint and Vitest presets", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/config") continue;
      const eslintConfig = await readText(join(pkg.directory, "eslint.config.mjs"));
      const vitestConfig = await readText(join(pkg.directory, "vitest.config.mts"));

      expect(eslintConfig, `${pkg.name} eslint config`).toContain("@v2/config/eslint");
      expect(vitestConfig, `${pkg.name} vitest config`).toContain("@v2/config/vitest");
    }
  });
});
