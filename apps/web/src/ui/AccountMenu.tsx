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
import type { AccountOption } from "@v2/capabilities";
import { Building2, Check, UserRound } from "lucide-react";
import Link from "next/link";

import { initialsOf } from "./initials";

import { switchAccountFormAction } from "@/app/(app)/account-actions";
import { routes } from "@/src/routes";
import { signOutAction } from "@/src/server/identity/signOutAction";
import type { SessionActor } from "@/src/server/identity/types";

function roleLabel(account: AccountOption): string {
  return account.personal ? "Personal" : (account.role ?? "member");
}

function AccountIcon({ personal }: { personal: boolean }) {
  return personal ? <UserRound aria-hidden /> : <Building2 aria-hidden />;
}

export function AccountMenu({
  session,
  accounts = [],
}: {
  session: SessionActor;
  accounts?: AccountOption[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Account menu"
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

        {accounts.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Your accounts</DropdownMenuLabel>

            {accounts.map((account) => {
              const current = account.active ? "true" : undefined;

              return (
                <DropdownMenuItem key={account.id} asChild>
                  <form action={switchAccountFormAction}>
                    <input type="hidden" name="accountId" value={account.id} />
                    <button
                      type="submit"
                      className="flex w-full items-center gap-2 text-left"
                      aria-current={current}
                    >
                      <AccountIcon personal={account.personal} />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{account.name}</span>
                        <span className="text-muted-foreground text-xs">{roleLabel(account)}</span>
                      </span>
                      {Boolean(account.active) && <Check aria-hidden className="ms-auto" />}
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
