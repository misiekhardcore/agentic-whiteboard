import { createConfig } from "@v2/config/eslint";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

const nextCoreWebVitals = nextVitals.map((config) =>
  config.name === "next/typescript" ? { ...config, plugins: {} } : config,
);

const typeScriptParser = { ...nextTypeScript[0], plugins: {} };

export default createConfig({
  tsconfigRootDir: import.meta.dirname,
  enforceNoReExports: true,
  extra: [...nextCoreWebVitals, typeScriptParser],
});
