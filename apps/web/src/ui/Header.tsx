import { Badge } from "@konopskidev/ui/components/badge";
import { SidebarTrigger } from "@konopskidev/ui/components/sidebar";
import Link from "next/link";

import { AccountMenu } from "./AccountMenu";
import { HeaderThemeSwitcher } from "./HeaderThemeSwitcher";
import type { Navigation } from "./navigation/navigationItems";
import { NavLink } from "./navigation/NavLink";

import { routes } from "@/src/routes";
import type { SessionActor } from "@/src/server/identity/types";

export type ShellUsage = {
  planName: string;
  used: number;
  included: number;
};

export function Header({
  session,
  navigation,
  usage,
}: {
  session: SessionActor;
  navigation: Navigation;
  usage: ShellUsage | null;
}) {
  const dashboard = navigation.primary.find((item) => item.href === routes.dashboard);

  return (
    <header className="flex h-(--app-header-height) shrink-0 items-center justify-between gap-4 border-b border-border px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger />

        <Link
          href={routes.dashboard}
          className="font-display text-base font-semibold tracking-tight whitespace-nowrap"
        >
          WorkspAIce
        </Link>

        {dashboard !== undefined ? (
          <span className="ms-3 hidden sm:inline">
            <NavLink href={dashboard.href} label={dashboard.label} exact />
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-3">
        <HeaderThemeSwitcher />

        {usage !== null ? (
          <>
            <Badge variant="secondary">{usage.planName}</Badge>
            <span
              className="hidden text-sm text-muted-foreground sm:inline"
              aria-label={`Prompts used ${usage.used} of ${usage.included}`}
            >
              {usage.used} / {usage.included}
            </span>
          </>
        ) : null}

        <span data-slot="account-switcher" className="contents" />
        <span data-slot="notifications" className="contents" />

        <AccountMenu session={session} />
      </div>
    </header>
  );
}
