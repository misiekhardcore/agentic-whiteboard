import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  include: ["src/**/*.spec.ts"],
  coverage: {
    thresholds: { lines: 79, functions: 68, branches: 72, statements: 76 },
  },
});
