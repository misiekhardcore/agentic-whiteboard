import { can } from "@v2/capabilities";
import type { Actor, Role } from "@v2/contracts";

import { routes } from "@/src/routes";

export type NavigationItem = {
  href: string;
  label: string;
};

export type Navigation = {
  primary: NavigationItem[];
  settings: NavigationItem[];
};

export function navigationFor({
  actor,
  role,
  accountId,
}: {
  actor: Actor;
  role: Role | null;
  accountId: string;
}): Navigation {
  const settings: NavigationItem[] = [
    { href: routes.dashboardSettings, label: "General" },
    { href: routes.dashboardBilling, label: "Billing" },
  ];

  if (role === null) {
    settings.push({ href: routes.dashboardOrganization, label: "Organization" });
  } else if (can(actor, "member.read", { accountId, role })) {
    settings.push({ href: routes.dashboardOrganization, label: "Members" });
  }

  return {
    primary: [
      { href: routes.dashboard, label: "Dashboard" },
      { href: routes.workspaces, label: "Workspaces" },
      { href: routes.dashboardSettings, label: "Settings" },
    ],
    settings,
  };
}
