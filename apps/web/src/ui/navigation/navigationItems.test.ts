import type { Actor, Role } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { navigationFor } from "./navigationItems";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};

function settingsFor(role: Role | null) {
  return navigationFor({ actor: person, role, organizationId: "org-1" }).settings.map(
    (item) => item.label,
  );
}

describe("navigationFor", () => {
  it("names the top-level destinations, the dashboard first", () => {
    const navigation = navigationFor({ actor: person, role: "member", organizationId: "org-1" });

    expect(navigation.primary.map((item) => item.label)).toEqual([
      "Dashboard",
      "Workspaces",
      "Settings",
    ]);
    expect(navigation.primary.map((item) => item.href)).toEqual([
      "/dashboard",
      "/workspaces",
      "/dashboard/settings",
    ]);
  });

  it("shows the Members section to owners and admins", () => {
    expect(settingsFor("owner")).toEqual(["Profile", "Billing", "Members"]);
    expect(settingsFor("admin")).toEqual(["Profile", "Billing", "Members"]);
  });

  it("hides the Members section from a member but keeps Billing visible", () => {
    expect(settingsFor("member")).toEqual(["Profile", "Billing"]);
  });

  it("groups the sidebar after v1, without the entries that have no page", () => {
    const navigation = navigationFor({ actor: person, role: "member", organizationId: "org-1" });

    expect(navigation.sidebar).toEqual([
      {
        label: null,
        items: [{ href: "/dashboard", label: "Dashboard" }],
      },
      {
        label: "My workspaces",
        items: [
          {
            href: "/workspaces",
            label: "All workspaces",
            exclude: ["/workspaces/archive"],
          },
          { href: "/workspaces/archive", label: "Archived" },
        ],
      },
      {
        label: "Others",
        items: [
          { href: "/dashboard/organization", label: "Organizations" },
          { href: "/dashboard/billing", label: "Billing" },
          { href: "/dashboard/settings", label: "Settings" },
        ],
      },
    ]);
  });

  it("names the Organization section on a personal organization, which has no member list", () => {
    expect(settingsFor(null)).toEqual(["Profile", "Billing", "Organization"]);
  });
});
