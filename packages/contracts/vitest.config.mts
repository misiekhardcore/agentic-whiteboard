import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 91, functions: 86, branches: 73, statements: 86 },
  },
});
