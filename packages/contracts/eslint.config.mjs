import { createConfig } from "@v2/config/eslint";

const packageEntry = {
  files: ["src/index.ts", "src/testing/index.ts", "src/conformance/index.ts"],
  rules: { "v2/no-reexports": "off" },
};

export default createConfig({ tsconfigRootDir: import.meta.dirname, extra: [packageEntry] });
