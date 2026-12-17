import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ShellUsage } from "../usage";

import { DashboardSidebar } from "./DashboardSidebar";
import { navigationFor } from "./navigationItems";

const navigation = navigationFor({
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  role: "member",
  organizationId: "org-1",
});

const usage: ShellUsage = {
  planName: "Free",
  used: 3,
  reserved: 0,
  limit: 20,
  remaining: 17,
  periodEnd: null,
  upgrade: null,
};

function markupOf(next: ShellUsage | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <DashboardSidebar navigation={navigation} usage={next} />
    </SidebarProvider>,
  );
}

function textOf(next: ShellUsage | null): string {
  return markupOf(next)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

describe("DashboardSidebar", () => {
  it("carries the v1 groups in order, with real destinations only", () => {
    const markup = markupOf(usage);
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
    const text = textOf(usage);

    expect(text).toContain("Free");
    expect(text).toContain("3/20");
  });
});
