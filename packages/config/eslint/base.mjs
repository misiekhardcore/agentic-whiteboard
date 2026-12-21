import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import eslintConfigPrettier from "eslint-config-prettier";
import importX from "eslint-plugin-import-x";
import react from "eslint-plugin-react";
import globals from "globals";
import tseslint from "typescript-eslint";

import noComments from "./rules/no-comments.mjs";
import noNeverRecord from "./rules/no-never-record.mjs";
import noObjectType from "./rules/no-object-type.mjs";
import noReExports from "./rules/no-reexports.mjs";

const TYPESCRIPT_FILES = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"];

const JSX_BOUNDARY_TYPES = new Set(["JSXElement", "JSXFragment"]);

function isJSXAttributeValue(node) {
  let parent = node.parent;
  while (parent && !JSX_BOUNDARY_TYPES.has(parent.type)) {
    if (parent.type === "JSXAttribute") return true;
    parent = parent.parent;
  }
  return false;
}

const baseJsxNoLeakedRender = react.rules["jsx-no-leaked-render"];
const jsxNoLeakedRender = {
  meta: baseJsxNoLeakedRender.meta,
  create(context) {
    const visitors = baseJsxNoLeakedRender.create(context);
    return Object.fromEntries(
      Object.entries(visitors).map(([selector, handler]) => [
        selector,
        (node) => {
          if (!isJSXAttributeValue(node)) handler(node);
        },
      ]),
    );
  },
};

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
      plugins: { v2: { rules: { "no-comments": noComments } } },
      rules: { "v2/no-comments": "error" },
    },
    {
      files: ["**/*.tsx"],
      ...react.configs.flat.recommended,
      settings: { react: { version: "19.3" } },
      plugins: {
        ...react.configs.flat.recommended.plugins,
        "v2-react": { rules: { "jsx-no-leaked-render": jsxNoLeakedRender } },
      },
      rules: {
        ...react.configs.flat.recommended.rules,
        "react/jsx-no-leaked-render": "off",
        "v2-react/jsx-no-leaked-render": ["error", { validStrategies: ["coerce"] }],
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
            "no-never-record": noNeverRecord,
            "no-object-type": noObjectType,
            "no-reexports": noReExports,
          },
        },
      },
      rules: {
        "v2/no-comments": "error",
        "v2/no-never-record": "error",
        "v2/no-object-type": "error",
        "v2/no-reexports": "error",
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
    ...extra,
    eslintConfigPrettier,
  );
}
