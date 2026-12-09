import { Button } from "@konopskidev/ui/components/button";
import { Progress } from "@konopskidev/ui/components/progress";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
} from "@konopskidev/ui/components/sidebar";
import {
  Archive,
  CreditCard,
  LayoutDashboard,
  LayoutGrid,
  Plus,
  Settings,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { ShellUsage } from "../Header";

import type { Navigation } from "./navigationItems";
import { SidebarMenuLink } from "./SidebarMenuLink";

import { routes } from "@/src/routes";

const ICONS: Readonly<Record<string, LucideIcon>> = {
  [routes.dashboard]: LayoutDashboard,
  [routes.workspaces]: LayoutGrid,
  [routes.workspacesArchive]: Archive,
  [routes.dashboardOrganization]: Users,
  [routes.dashboardBilling]: CreditCard,
  [routes.dashboardSettings]: Settings,
};

export function DashboardSidebar({
  navigation,
  createWorkspaceAction,
  usage,
}: {
  navigation: Navigation;
  createWorkspaceAction: () => Promise<void>;
  usage: ShellUsage | null;
}) {
  const group = navigation.sidebar[0];
  const percent =
    usage !== null && usage.included > 0
      ? Math.min(100, Math.round((usage.used / usage.included) * 100))
      : 0;

  return (
    <Sidebar
      className="top-(--app-header-height) h-[calc(100svh-var(--app-header-height))]"
      variant="sidebar"
    >
      <SidebarHeader>Dashboard</SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <form action={createWorkspaceAction}>
              <Button type="submit" size="sm" className="w-full">
                <Plus aria-hidden />
                Create new workspace
              </Button>
            </form>
          </SidebarGroupContent>
        </SidebarGroup>

        {group !== undefined ? (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const Icon = ICONS[item.href];
                  return (
                    <SidebarMenuLink key={item.href} href={item.href} exact>
                      {Icon !== undefined ? <Icon aria-hidden /> : null}
                      {item.label}
                    </SidebarMenuLink>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null}

        {navigation.sidebar.slice(1).map((sidebarGroup) => (
          <SidebarGroup key={sidebarGroup.label ?? ""}>
            {sidebarGroup.label !== null ? (
              <SidebarGroupLabel>{sidebarGroup.label}</SidebarGroupLabel>
            ) : null}
            <SidebarGroupContent>
              <SidebarMenu>
                {sidebarGroup.items.map((item) => {
                  const Icon = ICONS[item.href];
                  return (
                    <SidebarMenuLink key={item.href} href={item.href} exclude={item.exclude}>
                      {Icon !== undefined ? <Icon aria-hidden /> : null}
                      {item.label}
                    </SidebarMenuLink>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        {usage !== null ? (
          <SidebarGroup>
            <SidebarGroupContent className="flex flex-col gap-2 px-2">
              <p className="text-sm">
                <span className="font-medium">{usage.planName}</span>{" "}
                <span className="text-muted-foreground">plan</span>
              </p>
              <Progress value={percent} aria-label="Prompts used" />
              <p className="text-xs text-muted-foreground">
                {usage.used} / {usage.included} prompts
              </p>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null}
      </SidebarContent>
    </Sidebar>
  );
}
