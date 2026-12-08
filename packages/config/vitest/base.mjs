import { defineConfig } from "vitest/config";

export function createVitestConfig(options = {}) {
  return defineConfig({
    test: {
      environment: "node",
      include: options.include ?? ["src/**/*.test.ts", "test/**/*.test.ts"],
      passWithNoTests: false,
    },
  });
}
