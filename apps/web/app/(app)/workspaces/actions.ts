"use server";

import { createWorkspace, invoke } from "@v2/capabilities";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

export async function createWorkspaceAction(
  _previous: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const rawName = formData.get("name");
  const rawDescription = formData.get("description");
  const name = typeof rawName === "string" ? rawName.trim() : "";

  if (name === "") return { error: "Give the workspace a name." };

  const result = await invoke(createWorkspace, capabilityContext(session, await headers()), {
    name,
    description: typeof rawDescription === "string" ? rawDescription.trim() : "",
  });

  if (!result.ok) return { error: `The workspace could not be created: ${result.error}.` };

  redirect(routes.workspace(result.workspace.id));
}
