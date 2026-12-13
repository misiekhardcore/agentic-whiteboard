import type { WorkspaceStatus } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { columnOf, columnsOf, neighbours, reorderColumn } from "./boardOrder";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

function card(id: string, name: string, status: WorkspaceStatus, position: number) {
  return {
    id,
    name,
    description: null,
    status,
    statusLabel: status,
    position,
    surfaces: ["doc"],
    lastActivity: "today",
    touchedBy: null,
    creator: null,
    archivedAt: null,
  } satisfies WorkspaceCardWorkspace;
}

const planning = [card("1", "Second", "PLANNING", 20), card("2", "First", "PLANNING", 10)];
const progress = [card("3", "Third", "IN_PROGRESS", 0)];

describe("columnsOf", () => {
  it("puts every card in its stage, ordered by position", () => {
    const columns = columnsOf([...planning, ...progress]);

    expect(columns.PLANNING.map((workspace) => workspace.name)).toEqual(["First", "Second"]);
    expect(columns.IN_PROGRESS.map((workspace) => workspace.name)).toEqual(["Third"]);
    expect(columns.DONE).toEqual([]);
  });
});

describe("columnOf", () => {
  const columns = columnsOf([...planning, ...progress]);

  it("finds a column by its own id and a card by its id", () => {
    expect(columnOf(columns, "IN_REVIEW")).toBe("IN_REVIEW");
    expect(columnOf(columns, "3")).toBe("IN_PROGRESS");
    expect(columnOf(columns, "missing")).toBeNull();
  });
});

describe("reorderColumn", () => {
  it("moves a card to the hovered index and keeps the same array when nothing changes", () => {
    const columns = columnsOf(planning);
    const reordered = reorderColumn(columns, "PLANNING", "1", "2");

    expect(reordered.PLANNING.map((workspace) => workspace.name)).toEqual(["Second", "First"]);
    expect(reorderColumn(columns, "PLANNING", "1", "1")).toBe(columns);
  });
});

describe("neighbours", () => {
  it("names the cards on both sides of the moved one", () => {
    const column = columnsOf(planning).PLANNING;

    expect(neighbours(column, "2")).toEqual({ previousId: null, nextId: "1" });
    expect(neighbours(column, "1")).toEqual({ previousId: "2", nextId: null });
  });
});
