import type { Actor, Role } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { navigationFor } from "./navigationItems";

const person: Actor = { type: "user", userId: "user-1", accountId: "org-1" };

function settingsFor(role: Role | null) {
  return navigationFor({ actor: person, role, accountId: "org-1" }).settings.map(
    (item) => item.label,
  );
}

describe("navigationFor", () => {
  it("names the two top-level destinations", () => {
    const navigation = navigationFor({ actor: person, role: "member", accountId: "org-1" });

    expect(navigation.primary.map((item) => item.label)).toEqual(["Workspaces", "Settings"]);
    expect(navigation.primary.map((item) => item.href)).toEqual([
      "/workspaces",
      "/dashboard/settings",
    ]);
  });

  it("shows the Members section to owners and admins", () => {
    expect(settingsFor("owner")).toEqual(["General", "Billing", "Members"]);
    expect(settingsFor("admin")).toEqual(["General", "Billing", "Members"]);
  });

  it("hides the Members section from a member but keeps Billing visible", () => {
    expect(settingsFor("member")).toEqual(["General", "Billing"]);
  });

  it("names the Organization section on a personal account, which has no member list", () => {
    expect(settingsFor(null)).toEqual(["General", "Billing", "Organization"]);
  });
});
