import { join, relative } from "node:path";

import {
  importsIn,
  listFiles,
  loadPackages,
  matchesPackage,
  readText,
  repoRoot,
  SOURCE_EXTENSIONS,
} from "@v2/config/workspace";
import { describe, expect, it } from "vitest";

const FRAMEWORKS = ["next", "react", "react-dom", "@v2/db", "@v2/web", "@v2/agent"];

describe("the capability kernel", () => {
  it("keeps frameworks, databases and apps out of the capability kernel", async () => {
    const kernel = (await loadPackages()).find((pkg) => pkg.name === "@v2/capabilities");
    if (kernel === undefined) throw new Error("The capability kernel package is missing");

    for (const file of await listFiles(join(kernel.directory, "src"))) {
      if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
      const source = await readText(file);

      for (const specifier of importsIn(source)) {
        expect(
          matchesPackage(specifier, FRAMEWORKS),
          `${relative(repoRoot, file)} imports ${specifier}`,
        ).toBe(false);
      }
    }
  });
});
