import { can } from "@v2/capabilities";
import type { Actor, Role } from "@v2/contracts";

import { routes } from "@/src/routes";

export type NavigationItem = {
  href: string;
  label: string;
};

export type Navigation = {
  /** The shell's top-level destinations. */
  primary: NavigationItem[];
  /** The sections inside settings. */
  settings: NavigationItem[];
};

/**
 * The navigation is a view of the same rule the Members capability enforces:
 * hiding an item is presentation, and a direct request is refused by
 * `organization.read`'s authorization. A personal account has no members
 * section, and a shared account shows it only to the roles that may manage it.
 *
 * New destinations are added when their surface exists; the shell never links a
 * page that would 404.
 */
export function navigationFor({
  actor,
  role,
  accountId,
}: {
  actor: Actor;
  role: Role | null;
  accountId: string;
}): Navigation {
  const settings: NavigationItem[] = [{ href: routes.dashboardSettings, label: "General" }];

  if (role !== null && can(actor, "member.read", { accountId, role })) {
    settings.push({ href: routes.dashboardOrganization, label: "Members" });
  }

  return {
    primary: [
      { href: routes.workspaces, label: "Workspaces" },
      { href: routes.dashboardSettings, label: "Settings" },
    ],
    settings,
  };
}
