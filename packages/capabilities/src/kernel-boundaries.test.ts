import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const root = new URL(".", import.meta.url);

function sourceFiles(): { name: string; source: string }[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => ({ name, source: readFileSync(new URL(name, root), "utf8") }));
}

describe("the capability kernel's boundaries", () => {
  it("never imports the content room, a database client or an app", () => {
    const forbidden = [/@hocuspocus/, /@v2\/db/, /from "yjs"/, /from "@tldraw/];

    for (const file of sourceFiles()) {
      for (const pattern of forbidden) {
        expect(file.source, `${file.name} must not import ${String(pattern)}`).not.toMatch(pattern);
      }
    }
  });

  it("leaves the content rows to the room owner's recorder", () => {
    const collaborators = sourceFiles().map((file) => file.name);

    expect(collaborators).not.toContain("recordChange.ts");
    expect(collaborators).not.toContain("doc-room.ts");
  });
});
