import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 91, functions: 94, branches: 83, statements: 89 },
  },
});
