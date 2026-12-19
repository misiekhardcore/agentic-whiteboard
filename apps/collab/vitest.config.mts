import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 83, functions: 89, branches: 73, statements: 82 },
  },
});
