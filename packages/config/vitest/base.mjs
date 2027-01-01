import { defineConfig } from "vitest/config";

export function createVitestConfig(options = {}) {
  return defineConfig({
    test: {
      environment: "node",
      include: options.include ?? ["src/**/*.test.ts", "test/**/*.test.ts"],
      passWithNoTests: false,
      ...(options.coverage === undefined
        ? {}
        : {
            coverage: {
              provider: "v8",
              reporter: ["text", "lcov"],
              reportsDirectory: "coverage",
              thresholds: options.coverage.thresholds,
            },
          }),
    },
  });
}
