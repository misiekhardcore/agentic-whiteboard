import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("content audit rows", () => {
  it("come from the snapshot store's recordChange, not from this service", () => {
    const service = readFileSync(new URL("./service.ts", import.meta.url), "utf8");
    const docRoom = readFileSync(
      new URL("../../../packages/db/src/doc-room.ts", import.meta.url),
      "utf8",
    );

    expect(service).toContain("saveWithChanges");
    expect(service).not.toMatch(/workspace_activity|workspaceActivity|insert\(/);
    expect(docRoom).toContain("recordChange(tx, change)");
  });
});
