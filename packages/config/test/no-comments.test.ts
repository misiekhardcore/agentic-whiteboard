import { Linter } from "eslint";
import { describe, expect, it } from "vitest";

import noComments from "../eslint/rules/no-comments.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-comments": noComments } } },
  rules: { "v2/no-comments": "error" },
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
  linterOptions: { reportUnusedDisableDirectives: "off" },
};

function lint(code: string) {
  return linter.verify(code, config);
}

describe("no-comments", () => {
  it("reports a line comment", () => {
    const messages = lint("export const a = 1;\n// explains the value\n");

    expect(messages.map((message) => message.messageId)).toEqual(["banned"]);
  });

  it("reports a block comment and a JSX-style comment", () => {
    expect(lint("/* why */\nexport const a = 1;\n")).toHaveLength(1);
    expect(lint("export const a = 1;\n\n/**\n * why\n */\n")).toHaveLength(1);
  });

  it("reports each comment separately", () => {
    expect(lint("// one\n// two\nexport const a = 1;\n")).toHaveLength(2);
  });

  it("leaves code without comments alone", () => {
    expect(lint('export const label = "a // b";\nconst url = "https://example.com";\n')).toEqual(
      [],
    );
  });

  it("allows the directives the toolchain needs", () => {
    expect(lint("// eslint-disable-next-line no-empty\n")).toEqual([]);
    expect(lint("// @ts-expect-error the SDK types lag\n")).toEqual([]);
    expect(lint("// prettier-ignore\n")).toEqual([]);
    expect(lint("/* turbopackIgnore: true */\n")).toEqual([]);
    expect(lint('/// <reference types="node" />\n')).toEqual([]);
  });
});
