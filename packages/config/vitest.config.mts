import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 89, functions: 88, branches: 77, statements: 87 },
  },
});
