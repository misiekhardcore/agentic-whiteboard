import { Linter } from "eslint";
import { describe, expect, it } from "vitest";

import noEndlessLoops from "../eslint/rules/no-endless-loops.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-endless-loops": noEndlessLoops } } },
  rules: { "v2/no-endless-loops": "error" },
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
  linterOptions: { reportUnusedDisableDirectives: "off" },
};

function lint(code: string) {
  return linter.verify(code, config);
}

describe("no-endless-loops", () => {
  it("reports a for loop without a test", () => {
    const messages = lint("for (;;) { break; }\n");

    expect(messages.map((message) => message.messageId)).toEqual(["banned"]);
  });

  it("reports a while or do-while loop whose test is always true", () => {
    expect(lint("while (true) {}\n")).toHaveLength(1);
    expect(lint("do {} while (true);\n")).toHaveLength(1);
    expect(lint("while (1) {}\n")).toHaveLength(1);
    expect(lint('while ("yes") {}\n')).toHaveLength(1);
    expect(lint("while ({}) {}\n")).toHaveLength(1);
  });

  it("reports a for loop whose test is always true", () => {
    expect(lint("for (let i = 0; true; i += 1) {}\n")).toHaveLength(1);
  });

  it("leaves bounded and variable-test loops alone", () => {
    expect(lint("for (let i = 0; i < 3; i += 1) {}\n")).toEqual([]);
    expect(lint("while (remaining > 0) { remaining -= 1; }\n")).toEqual([]);
    expect(lint("do { remaining -= 1; } while (remaining > 0);\n")).toEqual([]);
    expect(lint("while (next) { next = await read(); }\n")).toEqual([]);
  });

  it("leaves falsy constant loops alone", () => {
    expect(lint("while (false) {}\n")).toEqual([]);
    expect(lint("while (0) {}\n")).toEqual([]);
    expect(lint('while ("") {}\n')).toEqual([]);
  });
});
