import type { WorkspaceStatus } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import type { WorkspaceCardWorkspace } from "./WorkspaceCard";
import { WorkspaceIndex } from "./WorkspaceIndex";

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";

function card(
  id: string,
  name: string,
  status: WorkspaceStatus,
  position = 0,
): WorkspaceCardWorkspace {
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
  };
}

function textOf(workspaces: WorkspaceCardWorkspace[]): string {
  return renderToStaticMarkup(
    <ChangesProvider>
      <WorkspaceIndex workspaces={workspaces} />
    </ChangesProvider>,
  )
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

  it("orders the cards of a column by their position", () => {
    const text = textOf([
      card("1", "Second card", "PLANNING", 20),
      card("2", "First card", "PLANNING", 10),
    ]);

    expect(text.indexOf("First card")).toBeLessThan(text.indexOf("Second card"));
  });

  it("renders no refusal card and no Dismiss button; refusals belong to toasts", () => {
    const markup = renderToStaticMarkup(
      <ChangesProvider>
        <WorkspaceIndex workspaces={[card("1", "Alpha plan", "PLANNING")]} />
      </ChangesProvider>,
    );

    expect(markup).not.toContain("The card did not move.");
    expect(markup).not.toContain("Dismiss");
  });

  it("keeps the search box and the count line", () => {
    const markup = renderToStaticMarkup(
      <ChangesProvider>
        <WorkspaceIndex workspaces={[card("1", "Alpha plan", "PLANNING")]} />
      </ChangesProvider>,
    );

    expect(markup).toContain('placeholder="Search by name or description');
    expect(textOf([card("1", "Alpha plan", "PLANNING")])).toContain("1 workspace");
  });
});
