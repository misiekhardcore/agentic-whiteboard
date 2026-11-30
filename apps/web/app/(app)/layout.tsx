import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { PaymentBanner } from "./_components/payment-banner";

import { routes, signInPath } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import { AppShell } from "@/src/ui/AppShell";
import { ChangesSurface } from "@/src/ui/changes/ChangesSurface";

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

  // A failed payment follows the account, not one page, so the shell reads it
  // once and states it above whatever the page shows.
  const billing = await loadBillingView(session);
  const failure = billing?.paymentFailure ?? null;

  return (
    <AppShell
      session={session}
      banner={failure === null ? undefined : <PaymentBanner failure={failure} />}
    >
      <ChangesSurface>{children}</ChangesSurface>
    </AppShell>
  );
}
