"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { switchOrganization } from "@/src/server/identity/organizations";

export async function switchOrganizationFormAction(formData: FormData): Promise<void> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const organizationId = formData.get("organizationId");
  if (typeof organizationId !== "string" || organizationId.length === 0) return;

  await switchOrganization({ organizationId: organizationId, headers: await headers() });

  revalidatePath("/", "layout");
  redirect(routes.dashboard);
}
