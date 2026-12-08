import { SidebarProvider } from "@konopskidev/ui/components/sidebar";
import type { ReactNode } from "react";

import { Header } from "./Header";
import type { ShellUsage } from "./Header";
import { DashboardSidebar } from "./navigation/DashboardSidebar";
import { navigationFor } from "./navigation/navigationItems";

import type { SessionActor } from "@/src/server/identity/types";

export function AppShell({
  session,
  banner,
  usage,
  createWorkspaceAction,
  children,
}: {
  session: SessionActor;
  banner?: ReactNode;
  usage: ShellUsage | null;
  createWorkspaceAction: () => Promise<void>;
  children: ReactNode;
}) {
  const navigation = navigationFor({
    actor: session.actor,
    role: session.role,
    accountId: session.actor.accountId,
  });

  return (
    <SidebarProvider className="min-h-0! h-svh flex-col overflow-hidden">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>

      <Header session={session} navigation={navigation} usage={usage} />
      {banner}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <DashboardSidebar
          navigation={navigation}
          createWorkspaceAction={createWorkspaceAction}
          usage={usage}
        />
        <main
          id="main"
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none"
        >
          {children}
        </main>
      </div>
    </SidebarProvider>
  );
}
