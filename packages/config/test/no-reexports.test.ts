import { Linter } from "eslint";
import { describe, expect, it } from "vitest";

import noReExports from "../eslint/rules/no-reexports.mjs";

const linter = new Linter();

const config: Linter.Config = {
  plugins: { v2: { rules: { "no-reexports": noReExports } } },
  rules: { "v2/no-reexports": "error" },
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
  linterOptions: { reportUnusedDisableDirectives: "off" },
};

function lint(code: string) {
  return linter.verify(code, config);
}

describe("no-reexports", () => {
  it("reports an imported value that is exported again", () => {
    const messages = lint('import { a } from "./a";\nexport { a };\n');

    expect(messages.map((message) => message.messageId)).toEqual(["banned"]);
  });

  it("reports a renamed or otherwise renamed import", () => {
    expect(lint('import { a as b } from "./a";\nexport { b as c };\n')).toHaveLength(1);
    expect(lint('import b from "./a";\nexport { b as c };\n')).toHaveLength(1);
    expect(lint('import * as ns from "./a";\nexport { ns };\n')).toHaveLength(1);
  });

  it("reports an imported value that is the default export", () => {
    expect(lint('import { a } from "./a";\nexport default a;\n')).toHaveLength(1);
  });

  it("leaves a barrel file alone", () => {
    expect(lint('export { a } from "./a";\n')).toEqual([]);
    expect(lint('export { a as b } from "./a";\n')).toEqual([]);
    expect(lint('export * from "./a";\n')).toEqual([]);
    expect(lint('export { default } from "./a";\n')).toEqual([]);
  });

  it("leaves a local declaration and a local export alone", () => {
    expect(lint("export const a = 1;\nexport { a as b };\n")).toEqual([]);
    expect(lint('import { a } from "./a";\nexport const b = a;\n')).toEqual([]);
    expect(lint('import { a } from "./a";\nexport default function b() { return a; }\n')).toEqual(
      [],
    );
  });
});
