import { can } from "@v2/capabilities";
import type { Actor, Role } from "@v2/contracts";

import { routes } from "@/src/routes";

export type NavigationItem = {
  href: string;
  label: string;
  exclude?: readonly string[];
};

export type NavigationGroup = {
  label: string | null;
  items: NavigationItem[];
};

export type Navigation = {
  primary: NavigationItem[];
  settings: NavigationItem[];
  sidebar: NavigationGroup[];
};

export function navigationFor({
  actor,
  role,
  organizationId,
}: {
  actor: Actor;
  role: Role | null;
  organizationId: string;
}): Navigation {
  const settings: NavigationItem[] = [
    { href: routes.dashboardSettings, label: "Profile" },
    { href: routes.dashboardBilling, label: "Billing" },
  ];

  if (role === null) {
    settings.push({ href: routes.dashboardOrganization, label: "Organization" });
  } else if (can(actor, "member_read", { organizationId, role })) {
    settings.push({ href: routes.dashboardOrganization, label: "Members" });
  }

  return {
    primary: [
      { href: routes.dashboard, label: "Dashboard" },
      { href: routes.workspaces, label: "Workspaces" },
      { href: routes.dashboardSettings, label: "Settings" },
    ],
    settings,
    sidebar: [
      {
        label: null,
        items: [{ href: routes.dashboard, label: "Dashboard" }],
      },
      {
        label: "My workspaces",
        items: [
          {
            href: routes.workspaces,
            label: "All workspaces",
            exclude: [routes.workspacesArchive],
          },
          { href: routes.workspacesArchive, label: "Archived" },
        ],
      },
      {
        label: "Others",
        items: [
          { href: routes.dashboardOrganization, label: "Organizations" },
          { href: routes.dashboardBilling, label: "Billing" },
          { href: routes.dashboardSettings, label: "Settings" },
        ],
      },
    ],
  };
}
