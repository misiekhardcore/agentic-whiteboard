import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import eslintConfigPrettier from "eslint-config-prettier";
import importX from "eslint-plugin-import-x";
import react from "eslint-plugin-react";
import globals from "globals";
import tseslint from "typescript-eslint";

import noComments from "./rules/no-comments.mjs";
import noConditionalSpread from "./rules/no-conditional-spread.mjs";
import noEndlessLoops from "./rules/no-endless-loops.mjs";
import noNeverAs from "./rules/no-never-as.mjs";
import noNeverRecord from "./rules/no-never-record.mjs";
import noObjectType from "./rules/no-object-type.mjs";
import noReExports from "./rules/no-reexports.mjs";
import noUnknownAs from "./rules/no-unknown-as.mjs";

const TYPESCRIPT_FILES = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"];

const IGNORED = [
  "**/node_modules/**",
  "**/.next/**",
  "**/dist/**",
  "**/coverage/**",
  "**/playwright-report/**",
  "**/test-results/**",
  "**/blob-report/**",
  "**/next-env.d.ts",
  "**/drizzle/**",
];

export function createConfig({ tsconfigRootDir, extra = [] }) {
  return defineConfig(
    { ignores: IGNORED },
    js.configs.recommended,
    {
      rules: { "no-nested-ternary": "error" },
    },
    ...tseslint.configs.recommendedTypeChecked.map((config) => ({
      ...config,
      files: TYPESCRIPT_FILES,
    })),
    {
      files: ["**/*.mjs", "**/*.js"],
      plugins: { v2: { rules: { "no-comments": noComments, "no-endless-loops": noEndlessLoops } } },
      rules: { "v2/no-comments": "error", "v2/no-endless-loops": "error" },
    },
    {
      files: ["**/*.tsx"],
      ...react.configs.flat.recommended,
      settings: { react: { version: "19.3" } },
      rules: {
        ...react.configs.flat.recommended.rules,
        "react/jsx-no-leaked-render": ["error", { validStrategies: ["coerce"] }],
        "react/prop-types": "off",
        "react/react-in-jsx-scope": "off",
      },
    },
    {
      files: TYPESCRIPT_FILES,
      languageOptions: {
        globals: { ...globals.node },
        parserOptions: {
          projectService: true,
          tsconfigRootDir,
        },
      },
      plugins: {
        "import-x": importX,
        v2: {
          rules: {
            "no-comments": noComments,
            "no-conditional-spread": noConditionalSpread,
            "no-endless-loops": noEndlessLoops,
            "no-never-as": noNeverAs,
            "no-never-record": noNeverRecord,
            "no-object-type": noObjectType,
            "no-reexports": noReExports,
            "no-unknown-as": noUnknownAs,
          },
        },
      },
      rules: {
        "v2/no-comments": "error",
        "v2/no-conditional-spread": "error",
        "v2/no-endless-loops": "error",
        "@typescript-eslint/no-non-null-assertion": "error",
        "v2/no-never-as": "error",
        "v2/no-never-record": "error",
        "v2/no-object-type": "error",
        "v2/no-reexports": "error",
        "v2/no-unknown-as": "error",
        "import-x/no-duplicates": "error",
        "import-x/order": [
          "error",
          {
            groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
            "newlines-between": "always",
            alphabetize: { order: "asc", caseInsensitive: true },
          },
        ],
      },
    },
    {
      files: ["**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts"],
      rules: { "v2/no-never-as": "off" },
    },
    ...extra,
    eslintConfigPrettier,
  );
}
