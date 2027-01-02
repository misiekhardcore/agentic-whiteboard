import { describe, expect, it } from "vitest";

import { exportUrl } from "./export-download";

describe("export URLs", () => {
  it("addresses the workspace's own surface", () => {
    expect(exportUrl("ws-1", "document")).toBe("/api/workspaces/ws-1/export/document");
    expect(exportUrl("ws 1", "canvas")).toBe("/api/workspaces/ws%201/export/canvas");
  });
});
