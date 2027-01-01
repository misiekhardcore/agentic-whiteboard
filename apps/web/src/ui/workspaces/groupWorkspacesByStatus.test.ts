import type { WorkspaceStatus } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { groupWorkspacesByStatus } from "./groupWorkspacesByStatus";

type Item = {
  id: string;
  status: WorkspaceStatus;
};

function item(id: string, status: WorkspaceStatus): Item {
  return { id, status };
}

describe("groupWorkspacesByStatus", () => {
  it("puts every workspace under its stage, in stage order, keeping empty stages", () => {
    const columns = groupWorkspacesByStatus([
      item("done-1", "DONE"),
      item("planning-1", "PLANNING"),
      item("progress-1", "IN_PROGRESS"),
      item("planning-2", "PLANNING"),
    ]);

    expect(columns.map((column) => column.label)).toEqual([
      "Planning",
      "In progress",
      "In review",
      "Done",
    ]);
    expect(columns.map((column) => column.workspaces.map((workspace) => workspace.id))).toEqual([
      ["planning-1", "planning-2"],
      ["progress-1"],
      [],
      ["done-1"],
    ]);
  });

  it("keeps the incoming order inside a stage", () => {
    const columns = groupWorkspacesByStatus([
      item("newest", "PLANNING"),
      item("older", "PLANNING"),
    ]);

    expect(columns[0]?.workspaces.map((workspace) => workspace.id)).toEqual(["newest", "older"]);
  });
});
