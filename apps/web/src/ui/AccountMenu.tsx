import { Avatar, AvatarFallback } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import Link from "next/link";

import { routes } from "@/src/routes";
import { signOutAction } from "@/src/server/identity/signOutAction";
import type { SessionActor } from "@/src/server/identity/types";

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2
      ? `${words[0]?.charAt(0) ?? ""}${words[words.length - 1]?.charAt(0) ?? ""}`
      : (words[0]?.charAt(0) ?? "?");

  return letters.toUpperCase();
}

export function AccountMenu({ session }: { session: SessionActor }) {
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
            <AvatarFallback>{initialsOf(session.person.name)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate lg:inline">{session.person.name}</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate font-medium">{session.person.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            {session.person.email}
          </span>
        </DropdownMenuLabel>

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
