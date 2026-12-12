import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { PaymentBanner } from "./_components/payment-banner";

import { routes, signInPath } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import { AppShell } from "@/src/ui/AppShell";
import { ChangesSurface } from "@/src/ui/changes/ChangesSurface";
import { ChatSessionProvider } from "@/src/ui/chat/chat-session";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.home));

  const billing = await loadBillingView(session);
  const failure = billing?.paymentFailure ?? null;
  const usage =
    billing === null
      ? null
      : {
          planName: billing.plan.name,
          used: billing.credits.used + billing.credits.reserved,
          included: billing.credits.limit,
        };

  return (
    <AppShell
      session={session}
      banner={failure === null ? undefined : <PaymentBanner failure={failure} />}
      usage={usage}
    >
      <ChangesSurface>
        <ChatSessionProvider>{children}</ChatSessionProvider>
      </ChangesSurface>
    </AppShell>
  );
}
