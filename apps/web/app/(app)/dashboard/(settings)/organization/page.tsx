import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { can } from "@v2/capabilities";
import type { OrganizationSummary, OrganizationView } from "@v2/capabilities";
import { CHANGE_KEYS } from "@v2/contracts";
import type { OrganizationSecretsView } from "@v2/contracts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { CreateOrganizationForm } from "./_components/create-organization-form";
import { InviteMemberForm } from "./_components/invite-member-form";
import { ChangeRoleForm, RemoveMemberForm } from "./_components/member-controls";
import {
  ResendVerificationForm,
  SwitchOrganizationForm,
} from "./_components/organization-controls";
import { OrganizationForm } from "./_components/organization-form";
import { SecretsForm } from "./_components/secrets-form";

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

function OrganizationList({
  title,
  description,
  organizations,
  currentOrganizationId,
}: {
  title: string;
  description: string;
  organizations: OrganizationSummary[];
  currentOrganizationId: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {organizations.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing here yet.</p>
        ) : (
          <ul className="stack">
            {organizations.map(({ organization, member }) => (
              <li key={organization.id} className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium">{organization.name}</p>
                  <p className="text-muted-foreground text-sm">
                    {member.role} · {organization.memberCount} member
                    {organization.memberCount === 1 ? "" : "s"}
                  </p>
                </div>
                {organization.id === currentOrganizationId ? (
                  <Badge variant="secondary">Active</Badge>
                ) : (
                  <SwitchOrganizationForm organizationId={organization.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function SecretsCard({
  view,
  canEdit,
}: {
  view: OrganizationSecretsView | null;
  canEdit: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Secrets</CardTitle>
        <CardDescription>
          The chat and title providers, endpoints, model names and keys this organization brings.
          Without a secret for a use case the deployment&apos;s model is used.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <SecretsForm view={view} canEdit={canEdit} />
      </CardContent>
    </Card>
  );
}

function PersonalOrganizationSection({
  view,
  secrets,
  session,
}: {
  view: OrganizationView;
  secrets: OrganizationSecretsView | null;
  session: Awaited<ReturnType<typeof requireActor>>;
}) {
  const atCap = view.facts.ownedOrganizations >= 1;
  const canEdit =
    session !== null &&
    can(session.actor, "organization.secret.write", {
      organizationId: view.organization.id,
      role: view.role,
    });

  return (
    <>
      <SecretsCard view={secrets} canEdit={canEdit} />

      <Card>
        <CardHeader>
          <CardTitle>New organization</CardTitle>
          <CardDescription>
            An organization shares its workspaces, documents and agent history with its members.
          </CardDescription>
        </CardHeader>
        <CardContent className="stack">
          {!view.facts.emailVerified && (
            <>
              <Alert>
                <AlertDescription>
                  Verify your email address before creating an organization.
                </AlertDescription>
              </Alert>
              <ResendVerificationForm />
            </>
          )}
          {!!view.facts.emailVerified && !!atCap && (
            <Alert>
              <AlertDescription>
                You already own a shared organization. Switch to it below to manage it.
              </AlertDescription>
            </Alert>
          )}
          {!!view.facts.emailVerified && !atCap && <CreateOrganizationForm />}
        </CardContent>
      </Card>

      <OrganizationList
        title="Owned"
        description="The organization you started."
        organizations={view.owned}
        currentOrganizationId={view.organization.id}
      />
      <OrganizationList
        title="Member of"
        description="Organizations someone else invited you to."
        organizations={view.memberOf}
        currentOrganizationId={view.organization.id}
      />
    </>
  );
}

function SharedOrganizationSection({
  view,
  secrets,
  session,
  personUserId,
  personEmail,
}: {
  view: OrganizationView;
  secrets: OrganizationSecretsView | null;
  session: Awaited<ReturnType<typeof requireActor>>;
  personUserId: string;
  personEmail: string;
}) {
  const isManager = view.role === "owner" || view.role === "admin";
  const isOwner = view.role === "owner";
  const resource = { organizationId: view.organization.id, role: view.role };
  const canEditSecrets =
    session !== null && can(session.actor, "organization.secret.write", resource);

  return (
    <>
      <header className="stack-tight">
        <h1 className="text-2xl font-semibold">{view.organization.name}</h1>
        <p className="text-muted-foreground text-sm">
          Signed in as {personEmail} · your role is {view.role}
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
        </CardHeader>
        <CardContent>
          <OrganizationForm
            name={view.organization.name}
            logo={view.organization.logo}
            address={view.organization.slug}
            canRename={session !== null && can(session.actor, "organization.rename", resource)}
            canEditLogo={session !== null && can(session.actor, "organization.update", resource)}
          />
        </CardContent>
      </Card>

      <SecretsCard view={secrets} canEdit={canEditSecrets} />

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
          <CardDescription>
            Every member edits documents and runs the agent exactly as an owner does.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y">
            {view.members.map((member) => {
              const isSelf = member.userId === personUserId;
              const touchable = isManager && !isSelf && member.role !== "owner";

              return (
                <li
                  key={member.memberId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium">
                      {member.name}
                      {isSelf ? " (you)" : ""}
                    </p>
                    <p className="text-muted-foreground text-sm">{member.email}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {touchable ? (
                      <ChangeRoleForm
                        memberId={member.memberId}
                        role={member.role === "admin" ? "admin" : "member"}
                      />
                    ) : (
                      <Badge variant="secondary">{member.role}</Badge>
                    )}
                    {!!touchable && <RemoveMemberForm memberId={member.memberId} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending invitations</CardTitle>
          <CardDescription>
            An invitation belongs to one address, expires after 48 hours and is single-use.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {view.invitations.length === 0 ? (
            <p className="text-muted-foreground text-sm">No pending invitations.</p>
          ) : (
            <ul className="stack">
              {view.invitations.map((invitation) => (
                <li key={invitation.id} className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium">{invitation.email}</p>
                    <p className="text-muted-foreground text-sm">
                      {invitation.role} · expires {invitation.expiresAt.slice(0, 10)}
                    </p>
                  </div>
                  <Badge variant="secondary">Pending</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {!!isManager && (
        <Card>
          <CardHeader>
            <CardTitle>Invite someone</CardTitle>
            <CardDescription>
              They join with the role you choose once they accept with a verified address.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InviteMemberForm canInviteOwner={isOwner} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
