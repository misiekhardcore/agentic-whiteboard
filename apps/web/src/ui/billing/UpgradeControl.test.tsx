import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Header } from "../Header";
import { DashboardSidebar } from "../navigation/DashboardSidebar";
import { navigationFor } from "../navigation/navigationItems";
import type { ShellUsage } from "../usage";

import type { SessionActor } from "@/src/server/identity/types";

const session: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  person: { name: "Ada Lovelace", email: "ada@example.com", emailVerified: true },
  organization: { id: "org-1", name: "Personal organization", personal: true },
  role: "member",
};

const navigation = navigationFor({
  actor: session.actor,
  role: session.role,
  organizationId: "org-1",
});

const onFree: ShellUsage = {
  planName: "Free",
  used: 58,
  reserved: 0,
  limit: 60,
  remaining: 2,
  periodEnd: null,
  upgrade: { planId: "pro", name: "Pro" },
};

const onTopPlan: ShellUsage = {
  planName: "Enterprise",
  used: 10,
  reserved: 0,
  limit: 6000,
  remaining: 5990,
  periodEnd: null,
  upgrade: null,
};

const DIALOG = 'data-slot="upgrade-dialog"';

function headerOf(usage: ShellUsage): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <Header session={session} navigation={navigation} usage={usage} />
    </SidebarProvider>,
  );
}

function sidebarOf(usage: ShellUsage): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <DashboardSidebar navigation={navigation} usage={usage} />
    </SidebarProvider>,
  );
}

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("the upgrade control", () => {
  it("makes the header's meter the control that opens the dialog", () => {
    const markup = headerOf(onFree);

    expect(markup).toContain(DIALOG);
    expect(markup).toContain("<button");
    expect(textOf(markup)).toContain("58/60");
  });

  it("puts the same control in the sidebar footer", () => {
    const markup = sidebarOf(onFree);

    expect(markup).toContain(DIALOG);
    expect(textOf(markup)).toContain("Upgrade to Pro");
  });

  it("opens one dialog component from both surfaces, never two", () => {
    expect(headerOf(onFree).split(DIALOG)).toHaveLength(2);
    expect(sidebarOf(onFree).split(DIALOG)).toHaveLength(2);
  });

  it("offers nothing on the highest plan, and keeps the meter", () => {
    const header = headerOf(onTopPlan);
    const sidebar = sidebarOf(onTopPlan);

    expect(header).not.toContain(DIALOG);
    expect(sidebar).not.toContain(DIALOG);
    expect(textOf(header)).toContain("10/6000");
    expect(textOf(sidebar)).not.toContain("Upgrade to");
  });
});
