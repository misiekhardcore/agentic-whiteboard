import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { PersonalOrganizationSection } from "./_components/personal-organization-section";
import { SharedOrganizationSection } from "./_components/shared-organization-section";

import { requireActor } from "@/src/server/identity/actor";
import { loadOrganizationView, loadSecrets } from "@/src/server/identity/organizations";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";

export const metadata: Metadata = { title: "Organization" };
export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage() {
  const session = await requireActor();
  if (session === null) return null;

  const requestHeaders = await headers();
  const view = await loadOrganizationView(session, requestHeaders);
  if (view === null) notFound();

  const secrets = await loadSecrets(session, requestHeaders);

  return (
    <>
      <RefreshOnChanges keys={[CHANGE_KEYS.organization]} />
      {view.organization.personal ? (
        <PersonalOrganizationSection view={view} secrets={secrets} session={session} />
      ) : (
        <SharedOrganizationSection
          view={view}
          secrets={secrets}
          session={session}
          personUserId={session.actor.userId}
          personEmail={session.person.email}
        />
      )}
    </>
  );
}
