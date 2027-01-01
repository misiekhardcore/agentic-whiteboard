import { createVitestConfig } from "@v2/config/vitest";

export default createVitestConfig({
  coverage: {
    thresholds: { lines: 84, functions: 89, branches: 75, statements: 80 },
  },
});
