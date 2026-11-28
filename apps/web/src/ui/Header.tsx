import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import type { Navigation } from "./navigation/navigationItems";
import { NavLink } from "./navigation/NavLink";

import { routes } from "@/src/routes";
import { signOutAction } from "@/src/server/identity/signOutAction";
import type { SessionActor } from "@/src/server/identity/types";

/**
 * The one header every signed-in page shares: the brand, the primary
 * destinations, the account the request acts in and the person acting. The
 * account switcher (account settings slice) and the notification bell (tasks
 * slice) mount into the named slots; until then the slots are empty, so neither
 * ticket has to reshape this header.
 */
export function Header({ session, navigation }: { session: SessionActor; navigation: Navigation }) {
  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <Link href={routes.workspaces} className="font-display text-lg font-semibold">
          Agentic Whiteboard
        </Link>

        <nav aria-label="Main" className="flex items-center gap-4 text-sm">
          {navigation.primary.map((item) => (
            <NavLink key={item.href} href={item.href} label={item.label} />
          ))}
        </nav>

        <div className="ms-auto flex flex-wrap items-center gap-3 text-sm">
          <p className="min-w-0">
            <span className="text-muted-foreground">Account</span>{" "}
            <span className="font-medium">{session.account.name}</span>
          </p>

          {/* Filled by the account settings slice. */}
          <span data-slot="account-switcher" className="contents" />
          {/* Filled by the tasks and bell slice. */}
          <span data-slot="notifications" className="contents" />

          <div className="flex min-w-0 items-center gap-2 border-s border-border ps-3">
            <span className="min-w-0">
              <span className="block truncate font-medium">{session.person.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {session.person.email}
              </span>
            </span>
            <form action={signOutAction}>
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </div>
    </header>
  );
}
