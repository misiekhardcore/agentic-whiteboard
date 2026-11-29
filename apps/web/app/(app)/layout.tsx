import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { AppShell } from "@/src/ui/AppShell";

/**
 * The signed-in shell. It resolves the actor before rendering anything, so a
 * page under it can never run without one, and it mounts the header, the
 * navigation and the account once for every route — a page states its content
 * and never re-creates the container.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.home));

  return <AppShell session={session}>{children}</AppShell>;
}
