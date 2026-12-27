import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { loadActivityIndex } from "@/src/server/activity-index";
import { requireActor } from "@/src/server/identity/actor";
import { ActivityView } from "@/src/ui/activity/ActivityView";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const entries = await loadActivityIndex(session);

  return <ActivityView organizationName={session.organization.name} entries={entries} />;
}
