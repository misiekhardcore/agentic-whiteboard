import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { OrganizationSummary } from "@v2/capabilities";

import { SwitchOrganizationForm } from "./organization-controls";

export function OrganizationList({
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
