import Link from "next/link";
import type { ReactNode } from "react";

import { routes } from "@/src/routes";

/**
 * The settings shell. Members and Billing join this navigation in their own
 * tickets; the Organization section lives here so it is a section of settings
 * rather than a one-off page.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-10">
      <nav aria-label="Settings sections" className="flex items-center gap-6 text-sm">
        <Link href={routes.home} className="text-muted-foreground hover:text-foreground">
          Back
        </Link>
        <Link href={routes.organization} className="font-medium">
          Organization
        </Link>
      </nav>
      {children}
    </main>
  );
}
