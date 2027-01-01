import { Badge } from "@konopskidev/ui/components/badge";
import { SidebarTrigger } from "@konopskidev/ui/components/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@konopskidev/ui/components/tooltip";
import type { OrganizationOption } from "@v2/capabilities";

import { UpgradeControl } from "./billing/UpgradeControl";
import { BrandLockup } from "./BrandLockup";
import { HeaderThemeSwitcher } from "./HeaderThemeSwitcher";
import type { Navigation } from "./navigation/navigationItems";
import { NavLink } from "./navigation/NavLink";
import { OrganizationMenu } from "./OrganizationMenu";
import type { ShellUsage } from "./usage";

import { routes } from "@/src/routes";
import type { SessionActor } from "@/src/server/identity/types";

export function Header({
  session,
  navigation,
  usage,
  organizations = [],
}: {
  session: SessionActor;
  navigation: Navigation;
  usage: ShellUsage | null;
  organizations?: OrganizationOption[];
}) {
  const dashboard = navigation.primary.find((item) => item.href === routes.dashboard);

  return (
    <header className="flex h-(--app-header-height) shrink-0 items-center justify-between gap-4 border-b border-border px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2 no-underline">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <SidebarTrigger />
            </TooltipTrigger>
            <TooltipContent>Toggle Sidebar</TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <BrandLockup href={routes.dashboard} textClassName="whitespace-nowrap" />

        {dashboard !== undefined && (
          <span className="ms-3 hidden sm:inline">
            <NavLink href={dashboard.href} label={dashboard.label} exact />
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <HeaderThemeSwitcher />

        {usage !== null && (
          <>
            <Badge variant="secondary">{usage.planName}</Badge>
            <UpgradeControl usage={usage} variant="meter" className="hidden w-40 sm:flex" />
          </>
        )}

        <span data-slot="notifications" className="contents" />

        <OrganizationMenu session={session} organizations={organizations} />
      </div>
    </header>
  );
}
