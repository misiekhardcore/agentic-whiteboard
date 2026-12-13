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
import type { AccountSummary, OrganizationView } from "@v2/capabilities";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { ResendVerificationForm, SwitchAccountForm } from "./_components/account-controls";
import { CreateOrganizationForm } from "./_components/create-organization-form";
import { InviteMemberForm } from "./_components/invite-member-form";
import { ChangeRoleForm, RemoveMemberForm } from "./_components/member-controls";
import { OrganizationForm } from "./_components/organization-form";

import { requireActor } from "@/src/server/identity/actor";
import { loadOrganizationView } from "@/src/server/identity/organizations";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";

export const metadata: Metadata = { title: "Organization" };
export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage() {
  const session = await requireActor();
  if (session === null) return null;

  const view = await loadOrganizationView(session, await headers());
  if (view === null) notFound();

  return (
    <>
      <RefreshOnChanges keys={[CHANGE_KEYS.organization]} />
      {view.account.personal ? (
        <PersonalAccountSection view={view} />
      ) : (
        <SharedAccountSection
          view={view}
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
  accounts,
  currentAccountId,
}: {
  title: string;
  description: string;
  accounts: AccountSummary[];
  currentAccountId: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {accounts.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing here yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {accounts.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium">{account.name}</p>
                  <p className="text-muted-foreground text-sm">
                    {account.role} · {account.memberCount} member
                    {account.memberCount === 1 ? "" : "s"}
                  </p>
                </div>
                {account.id === currentAccountId ? (
                  <Badge variant="secondary">Active</Badge>
                ) : (
                  <SwitchAccountForm organizationId={account.id} />
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PersonalAccountSection({ view }: { view: OrganizationView }) {
  const atCap = view.facts.ownedOrganizations >= 1;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>New organization</CardTitle>
          <CardDescription>
            An organization shares its workspaces, documents and agent history with its members.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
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
        accounts={view.owned}
        currentAccountId={view.account.id}
      />
      <OrganizationList
        title="Member of"
        description="Organizations someone else invited you to."
        accounts={view.memberOf}
        currentAccountId={view.account.id}
      />
    </>
  );
}

function SharedAccountSection({
  view,
  session,
  personUserId,
  personEmail,
}: {
  view: OrganizationView;
  session: Awaited<ReturnType<typeof requireActor>>;
  personUserId: string;
  personEmail: string;
}) {
  const isManager = view.role === "owner" || view.role === "admin";
  const isOwner = view.role === "owner";
  const resource = { accountId: view.account.id, role: view.role ?? "member" };

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{view.account.name}</h1>
        <p className="text-muted-foreground text-sm">
          Signed in as {personEmail} · your role is {view.role}
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
          <CardDescription>
            The account’s name, picture and address. Members join it but cannot rename it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OrganizationForm
            name={view.account.name}
            logo={view.account.logo}
            address={view.account.slug}
            canRename={session !== null && can(session.actor, "organization.rename", resource)}
            canEditLogo={session !== null && can(session.actor, "organization.update", resource)}
          />
        </CardContent>
      </Card>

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
            <ul className="flex flex-col gap-3">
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
