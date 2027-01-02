import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { can } from "@v2/capabilities";
import type { OrganizationView } from "@v2/capabilities";
import type { OrganizationSecretsView } from "@v2/contracts";

import { InviteMemberForm } from "./invite-member-form";
import { ChangeRoleForm, RemoveMemberForm } from "./member-controls";
import { OrganizationForm } from "./organization-form";
import { SecretsCard } from "./secrets-card";

import type { SessionActor } from "@/src/server/identity/types";

export function SharedOrganizationSection({
  view,
  secrets,
  session,
  personUserId,
  personEmail,
}: {
  view: OrganizationView;
  secrets: OrganizationSecretsView | null;
  session: SessionActor | null;
  personUserId: string;
  personEmail: string;
}) {
  const isManager = view.role === "owner" || view.role === "admin";
  const isOwner = view.role === "owner";
  const resource = { organizationId: view.organization.id, role: view.role };
  const canEditSecrets =
    session !== null && can(session.actor, "organization_secret_write", resource);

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
            organizationId={view.organization.id}
            name={view.organization.name}
            logo={view.organization.logo}
            address={view.organization.slug}
            canRename={session !== null && can(session.actor, "organization_rename", resource)}
            canEditLogo={session !== null && can(session.actor, "organization_update", resource)}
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
                        email={member.email}
                        role={member.role === "admin" ? "admin" : "member"}
                      />
                    ) : (
                      <Badge variant="secondary">{member.role}</Badge>
                    )}
                    {!!touchable && (
                      <RemoveMemberForm memberId={member.memberId} email={member.email} />
                    )}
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
