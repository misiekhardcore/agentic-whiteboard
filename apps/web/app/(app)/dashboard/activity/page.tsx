import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";

export default async function DashboardActivityPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));
  redirect("/activity");
}
