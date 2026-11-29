import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { AppShell } from "@/src/ui/AppShell";

/**
 * Signed-in routes are not search results. The group layout carries the
 * directive so every page under it inherits it, and drops the homepage
 * canonical: claiming a private page is a duplicate of `/` is exactly wrong.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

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
