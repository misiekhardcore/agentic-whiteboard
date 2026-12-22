import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { PreferencesForm } from "./_components/preferences-form";
import { ProfileForm } from "./_components/profile-form";
import { SecurityForm } from "./_components/security-form";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadProfile } from "@/src/server/settings";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const profile = await loadProfile(session, await headers());
  if (profile === null) return null;

  return (
    <>
      <RefreshOnChanges keys={[CHANGE_KEYS.profile]} />
      <header className="stack-tight">
        <h1 className="font-display text-h2 font-semibold">Profile</h1>
        <p className="text-muted-foreground text-sm">
          Your name, picture and preferences follow you to every organization and every device.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>How you appear across the product.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm key={`${profile.name}|${profile.image ?? ""}`} profile={profile} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
          <CardDescription>The settings you use across the product.</CardDescription>
        </CardHeader>
        <CardContent>
          <PreferencesForm
            key={JSON.stringify(profile.preferences)}
            preferences={profile.preferences}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>Your password and the sessions that hold it.</CardDescription>
        </CardHeader>
        <CardContent>
          <SecurityForm hasPassword={profile.hasPassword} />
        </CardContent>
      </Card>
    </>
  );
}
