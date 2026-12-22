import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { Providers } from "../providers";

import { PaymentBanner } from "./_components/payment-banner";

import { routes, signInPath } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import { loadOrganizations, loadProfile } from "@/src/server/settings";
import { AppShell } from "@/src/ui/AppShell";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { ChangesSurface } from "@/src/ui/changes/ChangesSurface";
import { ChatSessionProvider } from "@/src/ui/chat/chat-session";
import { shellUsage } from "@/src/ui/usage";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.home));

  const requestHeaders = await headers();
  const organizations = await loadOrganizations(session, requestHeaders);
  const profile = await loadProfile(session, requestHeaders);
  const billing = await loadBillingView(session);
  const failure = billing?.paymentFailure ?? null;
  const usage = shellUsage(billing);

  return (
    <Providers preferences={profile?.preferences}>
      <ChatSessionProvider
        key={session.actor.organizationId}
        organizationId={session.actor.organizationId}
        initialReadAloud={profile?.preferences?.readAloud}
        initialReadAloudVoice={profile?.preferences?.readAloudVoice}
      >
        <ChangesSurface enabled>
          <AppShell
            session={session}
            banner={failure === null ? undefined : <PaymentBanner failure={failure} />}
            usage={usage}
            organizations={organizations}
          >
            <RefreshOnChanges
              keys={[CHANGE_KEYS.credits, CHANGE_KEYS.profile, CHANGE_KEYS.organization]}
            />
            {children}
          </AppShell>
        </ChangesSurface>
      </ChatSessionProvider>
    </Providers>
  );
}
