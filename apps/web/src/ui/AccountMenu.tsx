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
import Link from "next/link";

import { initialsOf } from "./initials";

import { routes } from "@/src/routes";
import { signOutAction } from "@/src/server/identity/signOutAction";
import type { SessionActor } from "@/src/server/identity/types";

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
            {session.person.image != null && <AvatarImage src={session.person.image} alt="" />}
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
