import type { ReactNode } from "react";

import { Header } from "./Header";
import { navigationFor } from "./navigation/navigationItems";

import type { SessionActor } from "@/src/server/identity/types";

export function AppShell({
  session,
  banner,
  children,
}: {
  session: SessionActor;
  banner?: ReactNode;
  children: ReactNode;
}) {
  const navigation = navigationFor({
    actor: session.actor,
    role: session.role,
    accountId: session.actor.accountId,
  });

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>
      <Header session={session} navigation={navigation} />
      {banner}
      <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        {children}
      </main>
    </div>
  );
}
