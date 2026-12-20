import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 86, functions: 79, branches: 75, statements: 83 },
  },
});
