import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import noNeverAs from "../eslint/rules/no-never-as.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-never-as": noNeverAs } } },
  rules: { "v2/no-never-as": "error" },
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: 2022,
    sourceType: "module",
  },
  linterOptions: { reportUnusedDisableDirectives: "off" },
};

function lint(code: string) {
  return linter.verify(code, config);
}

describe("no-never-as", () => {
  it("reports a cast to never", () => {
    expect(lint("const value = 1 as never;\n").map((message) => message.messageId)).toEqual([
      "banned",
    ]);
    expect(lint("const values = [1, 2] as never;\n")).toHaveLength(1);
  });

  it("leaves named casts and plain values alone", () => {
    expect(lint("const value = 1 as number;\n")).toEqual([]);
    expect(lint("const value = 1 satisfies number;\n")).toEqual([]);
  });
});
