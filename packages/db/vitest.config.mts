import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 80, functions: 69, branches: 74, statements: 77 },
  },
});
