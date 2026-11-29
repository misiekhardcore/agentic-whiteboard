import { fileURLToPath } from "node:url";

import { createVitestConfig } from "@v2/config/vitest";
import { defineConfig, mergeConfig } from "vitest/config";

// The app imports itself through `@/`, which Next resolves from tsconfig. A
// unit test that loads a route needs the same mapping.
// The app's route-level modules (robots, sitemap, the manifest, metadata and
// the landing page's presentational pieces) live under `app/`, so the suite
// has to reach them as well as `src/`.
export default mergeConfig(
  createVitestConfig({ include: ["src/**/*.test.ts", "app/**/*.test.{ts,tsx}"] }),
  defineConfig({
    resolve: {
      alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
    },
    // Next keeps `jsx: "preserve"` in tsconfig; the test runner has to compile
    // the landing page's presentational components, so it transforms JSX itself.
    oxc: { jsx: { runtime: "automatic" } },
  }),
);
