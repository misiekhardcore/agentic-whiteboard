import { describe, expect, it } from "vitest";

import { sidebarLinkIsActive } from "./sidebarLinkIsActive";

import { routes } from "@/src/routes";

describe("sidebarLinkIsActive", () => {
  it("marks only the archived link on the archived workspaces page", () => {
    const pathname = routes.workspacesArchive;

    expect(
      sidebarLinkIsActive(pathname, {
        href: routes.workspaces,
        exclude: [routes.workspacesArchive],
      }),
    ).toBe(false);
    expect(sidebarLinkIsActive(pathname, { href: routes.workspacesArchive })).toBe(true);
  });

  it("keeps all workspaces active on one workspace page", () => {
    expect(
      sidebarLinkIsActive(routes.workspace("ws_demo"), {
        href: routes.workspaces,
        exclude: [routes.workspacesArchive],
      }),
    ).toBe(true);
  });

  it("does not treat a longer sibling path as a child", () => {
    expect(sidebarLinkIsActive("/workspaces-other", { href: routes.workspaces })).toBe(false);
  });

  it("keeps the section active on its own child routes", () => {
    expect(
      sidebarLinkIsActive(routes.dashboardBillingInvoices, {
        href: routes.dashboardBilling,
      }),
    ).toBe(true);
  });

  it("matches exactly when exact is set", () => {
    expect(
      sidebarLinkIsActive(routes.dashboardSettings, { href: routes.dashboard, exact: true }),
    ).toBe(false);
    expect(sidebarLinkIsActive(routes.dashboard, { href: routes.dashboard, exact: true })).toBe(
      true,
    );
  });
});
