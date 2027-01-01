import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 83, functions: 87, branches: 71, statements: 82 },
  },
});
