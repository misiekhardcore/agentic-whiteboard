import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import type { BillingView } from "@v2/capabilities";
import { defaultPlan, planById } from "@v2/capabilities";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";
import { DashboardSidebar } from "./navigation/DashboardSidebar";
import { navigationFor } from "./navigation/navigationItems";
import { shellUsage } from "./usage";

import type { SessionActor } from "@/src/server/identity/types";

const session: SessionActor = {
  actor: { type: "user", userId: "user-1", accountId: "org-1" },
  person: { name: "Ada Lovelace", email: "ada@example.com", emailVerified: true },
  account: { id: "org-1", organizationId: "org-1", name: "Demo account" },
  role: "member",
};

const navigation = navigationFor({
  actor: session.actor,
  role: session.role,
  accountId: "org-1",
});

function view(): BillingView {
  const team = planById("team") ?? defaultPlan();

  return {
    account: { ownerType: "organization", ownerId: "org-1", name: "Demo account", personal: false },
    role: "member",
    canManage: false,
    plan: team,
    seats: 4,
    periodEnd: "2027-01-05T00:00:00.000Z",
    credits: { limit: 1500, used: 210, reserved: 5, remaining: 1285, grant: 5 },
    upgrade: null,
    subscription: null,
    paymentFailure: null,
    plans: [],
    invoices: [],
  };
}

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("the shell's credit figures", () => {
  it("states the person's used and included figures as the capability answered them", () => {
    expect(shellUsage(view())).toEqual({ planName: "Team", used: 210, included: 1500 });
  });

  it("has no figures without a billing view", () => {
    expect(shellUsage(null)).toBeNull();
  });

  it("shows one figure in both the header and the sidebar", () => {
    const usage = shellUsage(view());

    const header = textOf(
      renderToStaticMarkup(
        <SidebarProvider>
          <Header session={session} navigation={navigation} usage={usage} />
        </SidebarProvider>,
      ),
    );
    const sidebar = textOf(
      renderToStaticMarkup(
        <SidebarProvider>
          <DashboardSidebar navigation={navigation} usage={usage} />
        </SidebarProvider>,
      ),
    );

    expect(header).toContain("210 / 1500");
    expect(sidebar).toContain("210 / 1500");
  });
});
