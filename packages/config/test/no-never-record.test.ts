import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import noNeverRecord from "../eslint/rules/no-never-record.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-never-record": noNeverRecord } } },
  rules: { "v2/no-never-record": "error" },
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

describe("no-never-record", () => {
  it("reports Record<never, never>", () => {
    expect(
      lint("type Empty = Record<never, never>;\n").map((message) => message.messageId),
    ).toEqual(["banned"]);
    expect(lint("type Nested = { value: Record<never, never> };\n")).toHaveLength(1);
    expect(lint("function empty(): Record<never, never> { return {}; }\n")).toHaveLength(1);
  });

  it("leaves other records and text alone", () => {
    expect(lint("type Bag = Record<string, unknown>;\n")).toEqual([]);
    expect(lint("type NeverKeys = Record<never, string>;\n")).toEqual([]);
    expect(lint("type NeverValues = Record<string, never>;\n")).toEqual([]);
    expect(lint('const sample = "Record<never, never>";\n')).toEqual([]);
  });
});
