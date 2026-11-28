import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

/**
 * The settings section's landing. Editing the person and the account arrives
 * with the account settings slice; until then this states what the session
 * actually holds, so the route is a real answer rather than an empty shell.
 */
export default async function SettingsPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-h2 font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          The account you are acting in and the person acting in it.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
          <CardDescription>Read from the session on every request.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Name</dt>
              <dd className="font-medium">{session.person.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium">{session.person.email}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Account</dt>
              <dd className="font-medium">{session.account.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-medium">{session.role ?? "Personal account"}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
