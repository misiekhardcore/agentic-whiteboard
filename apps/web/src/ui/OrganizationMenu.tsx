import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import type { OrganizationOption } from "@v2/capabilities";
import { Building2, Check, UserRound } from "lucide-react";
import Link from "next/link";

import { initialsOf } from "./initials";

import { switchOrganizationFormAction } from "@/app/(app)/organization-actions";
import { routes } from "@/src/routes";
import { signOutAction } from "@/src/server/identity/signOutAction";
import type { SessionActor } from "@/src/server/identity/types";

function roleLabel(organization: OrganizationOption): string {
  return organization.personal ? "Personal" : (organization.role ?? "member");
}

function OrganizationIcon({ personal }: { personal: boolean }) {
  return personal ? <UserRound aria-hidden /> : <Building2 aria-hidden />;
}

export function OrganizationMenu({
  session,
  organizations = [],
}: {
  session: SessionActor;
  organizations?: OrganizationOption[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Organization menu"
          className="gap-2 px-2"
        >
          <Avatar className="size-7">
            {session.person.image != null && <AvatarImage src={session.person.image} alt="" />}
            <AvatarFallback>{initialsOf(session.person.name)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate lg:inline">{session.person.name}</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate font-medium">{session.person.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            {session.person.email}
          </span>
        </DropdownMenuLabel>

        {organizations.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Your organizations</DropdownMenuLabel>

            {organizations.map((organization) => {
              const current = organization.active ? "true" : undefined;

              return (
                <DropdownMenuItem key={organization.id} asChild>
                  <form action={switchOrganizationFormAction}>
                    <input type="hidden" name="organizationId" value={organization.id} />
                    <button
                      type="submit"
                      className="flex w-full items-center gap-2 text-left"
                      aria-current={current}
                    >
                      <OrganizationIcon personal={organization.personal} />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{organization.name}</span>
                        <span className="text-muted-foreground text-xs">
                          {roleLabel(organization)}
                        </span>
                      </span>
                      {Boolean(organization.active) && <Check aria-hidden className="ms-auto" />}
                    </button>
                  </form>
                </DropdownMenuItem>
              );
            })}
          </>
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link href={routes.dashboardSettings}>Settings</Link>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <form action={signOutAction}>
            <button type="submit" className="w-full text-left">
              Sign out
            </button>
          </form>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
