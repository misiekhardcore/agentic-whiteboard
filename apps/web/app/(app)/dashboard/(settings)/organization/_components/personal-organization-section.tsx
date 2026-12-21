import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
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

import { CreateOrganizationForm } from "./create-organization-form";
import { ResendVerificationForm } from "./organization-controls";
import { OrganizationList } from "./organization-list";
import { SecretsCard } from "./secrets-card";

import type { SessionActor } from "@/src/server/identity/types";

export function PersonalOrganizationSection({
  view,
  secrets,
  session,
}: {
  view: OrganizationView;
  secrets: OrganizationSecretsView | null;
  session: SessionActor | null;
}) {
  const atCap = view.facts.ownedOrganizations >= 1;
  const canEdit =
    session !== null &&
    can(session.actor, "organization_secret_write", {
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
