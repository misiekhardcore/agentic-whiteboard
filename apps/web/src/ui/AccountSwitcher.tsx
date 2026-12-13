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

import { switchAccountFormAction } from "@/app/(app)/account-actions";

function roleLabel(account: AccountOption): string {
  return account.personal ? "Personal" : (account.role ?? "member");
}

function AccountIcon({ personal }: { personal: boolean }) {
  return personal ? <UserRound aria-hidden /> : <Building2 aria-hidden />;
}

export function AccountSwitcher({ accounts }: { accounts: AccountOption[] }) {
  if (accounts.length === 0) return null;

  const active = accounts.find((account) => account.active) ?? accounts[0];
  const activeRole = active === undefined ? "" : roleLabel(active);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-2"
          aria-label="Switch account"
        >
          {active === undefined || active.personal ? (
            <UserRound aria-hidden />
          ) : (
            <Building2 aria-hidden />
          )}
          <span className="hidden max-w-32 truncate sm:inline">{active?.name ?? ""}</span>
          <span className="text-muted-foreground hidden text-xs md:inline">{activeRole}</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Your accounts</DropdownMenuLabel>
        <DropdownMenuSeparator />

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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
