import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 100, functions: 100, branches: 83, statements: 100 },
  },
});
