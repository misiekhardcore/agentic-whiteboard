import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DashboardSidebar } from "./DashboardSidebar";
import { navigationFor } from "./navigationItems";

const navigation = navigationFor({
  actor: { type: "user", userId: "user-1", accountId: "org-1" },
  role: "member",
  accountId: "org-1",
});

async function createWorkspace(): Promise<void> {}

function markupOf(usage: { planName: string; used: number; included: number } | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <DashboardSidebar
        navigation={navigation}
        createWorkspaceAction={createWorkspace}
        usage={usage}
      />
    </SidebarProvider>,
  );
}

function textOf(usage: { planName: string; used: number; included: number } | null): string {
  return markupOf(usage)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

describe("DashboardSidebar", () => {
  it("carries the v1 groups in order, with real destinations only", () => {
    const markup = markupOf({ planName: "Free", used: 3, included: 20 });
    const text = markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    const dashboard = text.indexOf("Dashboard");
    const mine = text.indexOf("My workspaces");
    const all = text.indexOf("All workspaces");
    const archived = text.indexOf("Archived");
    const others = text.indexOf("Others");
    const organizations = text.indexOf("Organizations");
    const billing = text.indexOf("Billing");
    const settings = text.indexOf("Settings");

    expect(dashboard).toBeGreaterThan(-1);
    expect(mine).toBeGreaterThan(dashboard);
    expect(all).toBeGreaterThan(mine);
    expect(archived).toBeGreaterThan(all);
    expect(others).toBeGreaterThan(archived);
    expect(organizations).toBeGreaterThan(others);
    expect(billing).toBeGreaterThan(organizations);
    expect(settings).toBeGreaterThan(billing);
    expect(markup).toContain('href="/workspaces/archive"');
    expect(text).not.toContain("Shared");
    expect(text).not.toContain("AI Helper");
    expect(text).toContain("Create new workspace");
  });

  it("shows the plan meter from the billing view", () => {
    const text = textOf({ planName: "Free", used: 3, included: 20 });

    expect(text).toContain("Free");
    expect(text).toContain("3 / 20");
  });
});
