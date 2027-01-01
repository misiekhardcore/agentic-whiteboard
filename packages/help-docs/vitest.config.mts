import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 93, functions: 100, branches: 87, statements: 90 },
  },
});
