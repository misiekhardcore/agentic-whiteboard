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
 * The navigation is a view of the same rule the Organization capability
 * enforces: hiding an item is presentation, and a direct request is refused by
 * `organization.read`'s authorization. A personal account's section is where it
 * starts or joins an organization, so it is always shown; a shared account's
 * section lists its people, so only the roles that may manage it see it.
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
  const settings: NavigationItem[] = [
    { href: routes.dashboardSettings, label: "General" },
    // Every account has a plan, so every role can see what it pays for; only
    // an owner or admin is offered the controls, and the capability refuses a
    // direct call.",
    { href: routes.dashboardBilling, label: "Billing" },
  ];

  if (role === null) {
    // A personal account has no member list; the section is its organizations and
    // the form that starts one.
    settings.push({ href: routes.dashboardOrganization, label: "Organization" });
  } else if (can(actor, "member.read", { accountId, role })) {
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
