import { fileURLToPath } from "node:url";

import { createVitestConfig } from "@v2/config/vitest";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(
  createVitestConfig({ include: ["src/**/*.test.{ts,tsx}", "app/**/*.test.{ts,tsx}"] }),
  defineConfig({
    resolve: {
      alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
    },
    oxc: { jsx: { runtime: "automatic" } },
  }),
);
