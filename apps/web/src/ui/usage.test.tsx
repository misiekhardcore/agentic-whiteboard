import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import type { BillingView } from "@v2/capabilities";
import { defaultPlan, planById } from "@v2/capabilities";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Header } from "./Header";
import { DashboardSidebar } from "./navigation/DashboardSidebar";
import { navigationFor } from "./navigation/navigationItems";
import { shellUsage } from "./usage";
import type { ShellUsage } from "./usage";

import type { SessionActor } from "@/src/server/identity/types";

const session: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  person: { name: "Ada Lovelace", email: "ada@example.com", emailVerified: true },
  organization: { id: "org-1", name: "Demo organization", personal: false },
  role: "member",
};

const navigation = navigationFor({
  actor: session.actor,
  role: session.role,
  organizationId: "org-1",
});

function view(
  credits: BillingView["credits"] = {
    limit: 1500,
    used: 210,
    reserved: 0,
    remaining: 1290,
    grant: 5,
  },
  upgrade: BillingView["upgrade"] = null,
): BillingView {
  const team = planById("team") ?? defaultPlan();

  return {
    organization: {
      id: "org-1",
      name: "Demo organization",
      ownerType: "organization",
      ownerId: "org-1",
      personal: false,
    },
    role: "member",
    canManage: false,
    plan: team,
    seats: 4,
    workspaces: { used: 2, limit: null },
    periodEnd: "2027-01-05T00:00:00.000Z",
    credits,
    upgrade,
    subscription: null,
    paymentFailure: null,
    plans: [],
    invoices: [],
  };
}

function headerOf(usage: ShellUsage | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <Header session={session} navigation={navigation} usage={usage} />
    </SidebarProvider>,
  );
}

function sidebarOf(usage: ShellUsage | null): string {
  return renderToStaticMarkup(
    <SidebarProvider>
      <DashboardSidebar navigation={navigation} usage={usage} />
    </SidebarProvider>,
  );
}

describe("the shell's credit figures", () => {
  it("states the person's figures as the capability answered them", () => {
    expect(shellUsage(view())).toEqual({
      planName: "Team",
      used: 210,
      reserved: 0,
      limit: 1500,
      remaining: 1290,
      periodEnd: "2027-01-05T00:00:00.000Z",
      upgrade: null,
    });
  });

  it("passes the upgrade path the capability answered through unchanged", () => {
    const usage = shellUsage(view(undefined, { planId: "enterprise", name: "Enterprise" }));

    expect(usage?.upgrade).toEqual({ planId: "enterprise", name: "Enterprise" });
  });

  it("has no figures without a billing view", () => {
    expect(shellUsage(null)).toBeNull();
  });

  it("never re-derives a figure the capability already answered", () => {
    const markup = headerOf(
      shellUsage(view({ limit: 1500, used: 210, reserved: 5, remaining: 1200, grant: 5 })),
    );

    expect(markup).toContain('title="1200 left · 5 reserved · resets 2027-01-05"');
    expect(markup).not.toContain("1285");
  });

  it("states used over the limit, and adds the reserved count while a run is live", () => {
    expect(headerOf(shellUsage(view()))).toContain("210/1500");
    expect(headerOf(shellUsage(view()))).toContain(
      'title="1290 left · 0 reserved · resets 2027-01-05"',
    );

    expect(
      headerOf(
        shellUsage(view({ limit: 1500, used: 210, reserved: 5, remaining: 1285, grant: 5 })),
      ),
    ).toContain("215/1500");
  });

  it("caps the bar at a full track", () => {
    const markup = headerOf(
      shellUsage(view({ limit: 1500, used: 3000, reserved: 0, remaining: 0, grant: 5 })),
    );

    expect(markup).toContain('aria-valuenow="100"');
    expect(markup).not.toContain('aria-valuenow="200"');
  });

  it("turns the count amber near the limit and destructive at it", () => {
    const near = headerOf(
      shellUsage(view({ limit: 1500, used: 1300, reserved: 0, remaining: 200, grant: 5 })),
    );
    const at = headerOf(
      shellUsage(view({ limit: 1500, used: 1500, reserved: 0, remaining: 0, grant: 5 })),
    );

    expect(near).toContain("text-amber-600");
    expect(at).toContain("text-destructive");
  });

  it("shows the count with no bar on a plan that reports no limit", () => {
    const markup = headerOf(
      shellUsage(view({ limit: 0, used: 210, reserved: 0, remaining: 0, grant: 5 })),
    );

    expect(markup).toContain("210 credits");
    expect(markup).not.toContain('data-slot="progress"');
  });

  it("shows one figure in both the header and the sidebar", () => {
    const usage = shellUsage(view());

    expect(headerOf(usage)).toContain("210/1500");
    expect(sidebarOf(usage)).toContain("210/1500");
  });
});
