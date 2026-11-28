import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { navigationFor } from "@/src/ui/navigation/navigationItems";
import { NavLink } from "@/src/ui/navigation/NavLink";

/**
 * The sections inside settings. The shell's header still owns Workspaces and
 * Settings; this is the settings navigation, and it reads the same `can` rule
 * the Organization capability enforces so a hidden link and a refused route
 * cannot disagree.
 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const navigation = navigationFor({
    actor: session.actor,
    role: session.role,
    accountId: session.actor.accountId,
  });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6">
      <nav
        aria-label="Settings sections"
        className="flex items-center gap-4 border-b border-border pb-3 text-sm"
      >
        {navigation.settings.map((item) => (
          <NavLink key={item.href} href={item.href} label={item.label} exact />
        ))}
      </nav>

      {children}
    </div>
  );
}
