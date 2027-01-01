import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import noConditionalSpread from "../eslint/rules/no-conditional-spread.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-conditional-spread": noConditionalSpread } } },
  rules: { "v2/no-conditional-spread": "error" },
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

describe("no-conditional-spread", () => {
  it("reports a conditional object spread in an object literal", () => {
    expect(
      lint("const value = { ...(flag ? { name: 'x' } : {}) };\n").map((m) => m.messageId),
    ).toEqual(["banned"]);
    expect(lint("const value = { ...(flag ? {} : { name: 'x' }) };\n")).toHaveLength(1);
    expect(lint("const value = { ...(flag ? { name: 'x' } : { other: 1 }) };\n")).toEqual([]);
  });

  it("leaves plain spreads and non-object branches alone", () => {
    expect(lint("const value = { ...other };\n")).toEqual([]);
    expect(lint("const value = { ...(flag ? first : second) };\n")).toEqual([]);
    expect(lint("const value = { ...(flag ? record : {}) };\n")).toEqual([]);
    expect(lint("const value = { ...(record ?? {}) };\n")).toEqual([]);
    expect(lint("const value = [...(flag ? [1] : [])];\n")).toEqual([]);
    expect(lint("call(...(flag ? { name: 'x' } : {}));\n")).toEqual([]);
  });
});
