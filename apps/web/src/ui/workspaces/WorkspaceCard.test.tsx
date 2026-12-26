import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import { ChangesProvider } from "@/src/ui/changes/ChangesProvider";

import { WorkspaceCard } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

function card(overrides: Partial<WorkspaceCardWorkspace> = {}): WorkspaceCardWorkspace {
  return {
    id: "workspace-1",
    name: "Onboarding flow",
    description: "The first week.",
    status: "PLANNING",
    statusLabel: "Planning",
    position: 10,
    surfaces: ["doc", "canvas"],
    lastActivity: "2 hours ago",
    touchedBy: "Grace",
    creator: "Ada",
    archivedAt: null,
    ...overrides,
  };
}

function textOf(workspace: WorkspaceCardWorkspace): string {
  return renderToStaticMarkup(
    <ChangesProvider>
      <WorkspaceCard workspace={workspace} />
    </ChangesProvider>,
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

describe("WorkspaceCard", () => {
  it("carries the name, the description, the creator, the surfaces and the last activity", () => {
    const text = textOf(card());

    expect(text).toContain("Onboarding flow");
    expect(text).toContain("The first week.");
    expect(text).toContain("Ada");
    expect(text).toContain("Last activity 2 hours ago · Grace");
    expect(text).toContain("Planning");
  });

  it("states when an archived card was archived instead of its last activity", () => {
    const text = textOf(card({ archivedAt: "2026-11-22T10:00:00.000Z" }));

    expect(text).toContain("Archived Nov 22, 2026");
    expect(text).not.toContain("Last activity");
  });

  it("renders its own menu, so every surface has the same operations", () => {
    const markup = renderToStaticMarkup(
      <ChangesProvider>
        <WorkspaceCard workspace={card()} />
      </ChangesProvider>,
    );

    expect(markup).toContain("Actions for Onboarding flow");
  });

  it("renders no stage when the surface states it, like a board column", () => {
    const markup = renderToStaticMarkup(
      <ChangesProvider>
        <WorkspaceCard workspace={card()} showStage={false} />
      </ChangesProvider>,
    );

    expect(markup).not.toContain("Planning");
  });
});
