import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { OrganizationSecretsView } from "@v2/contracts";

import { SecretsForm } from "./secrets-form";

export function SecretsCard({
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
