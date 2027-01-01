import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import noObjectType from "../eslint/rules/no-object-type.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-object-type": noObjectType } } },
  rules: { "v2/no-object-type": "error" },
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

describe("no-object-type", () => {
  it("reports the object keyword in type positions", () => {
    expect(lint("type Value = object;\n").map((message) => message.messageId)).toEqual(["banned"]);
    expect(lint("function read(input: object): void {}\n")).toHaveLength(1);
    expect(lint("type Values = object[];\n")).toHaveLength(1);
    expect(lint("type Bound<T extends object> = T;\n")).toHaveLength(1);
    expect(lint("type Pair = { left: object; right: object };\n")).toHaveLength(2);
  });

  it("leaves runtime typeof checks and names alone", () => {
    expect(lint('const isBag = (value: unknown) => typeof value === "object";\n')).toEqual([]);
    expect(lint("const object = 1;\nexport { object };\n")).toEqual([]);
    expect(lint("type Bag = Record<string, unknown>;\n")).toEqual([]);
    expect(lint("type Named = { object: string };\n")).toEqual([]);
  });
});
