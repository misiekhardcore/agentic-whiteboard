import { createVitestConfig } from "@v2/config/vitest";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(
  createVitestConfig(),
  defineConfig({ test: { fileParallelism: false } }),
);
