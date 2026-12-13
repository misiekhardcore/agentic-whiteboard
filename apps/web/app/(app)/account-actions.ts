"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { switchAccount } from "@/src/server/identity/organizations";

export async function switchAccountFormAction(formData: FormData): Promise<void> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const accountId = formData.get("accountId");
  if (typeof accountId !== "string" || accountId.length === 0) return;

  await switchAccount({ organizationId: accountId, headers: await headers() });

  revalidatePath("/", "layout");
  redirect(routes.dashboard);
}
