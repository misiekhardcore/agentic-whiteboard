import type { WorkspaceStatus } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { WorkspaceCardWorkspace } from "./WorkspaceCard";
import { WorkspaceIndex } from "./WorkspaceIndex";

function card(id: string, name: string, status: WorkspaceStatus): WorkspaceCardWorkspace {
  return {
    id,
    name,
    description: null,
    status,
    statusLabel: status,
    surfaces: ["doc"],
    lastActivity: "today",
    touchedBy: null,
  };
}

function textOf(workspaces: WorkspaceCardWorkspace[]): string {
  return renderToStaticMarkup(<WorkspaceIndex workspaces={workspaces} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

describe("WorkspaceIndex", () => {
  it("shows every stage as a column, in order, even when a stage is empty", () => {
    const text = textOf([
      card("1", "Alpha plan", "PLANNING"),
      card("2", "Beta review", "IN_REVIEW"),
    ]);

    const planning = text.indexOf("Planning");
    const progress = text.indexOf("In progress");
    const review = text.indexOf("In review");
    const done = text.indexOf("Done");

    expect(planning).toBeGreaterThan(-1);
    expect(progress).toBeGreaterThan(planning);
    expect(review).toBeGreaterThan(progress);
    expect(done).toBeGreaterThan(review);
    expect(text.indexOf("Alpha plan")).toBeGreaterThan(planning);
    expect(text.indexOf("Alpha plan")).toBeLessThan(progress);
    expect(text.indexOf("Beta review")).toBeGreaterThan(review);
    expect(text.indexOf("Beta review")).toBeLessThan(done);
    expect(text).toContain("No workspaces in in progress yet.");
  });

  it("keeps the search box and the count line", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceIndex workspaces={[card("1", "Alpha plan", "PLANNING")]} />,
    );

    expect(markup).toContain('placeholder="Search by name or description');
    expect(textOf([card("1", "Alpha plan", "PLANNING")])).toContain("1 workspace");
  });
});
