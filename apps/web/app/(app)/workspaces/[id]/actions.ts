"use server";

import { archiveWorkspace, invoke, restoreWorkspace } from "@v2/capabilities";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { routes } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

export async function setArchivedAction(workspaceId: string, archived: boolean): Promise<void> {
  const session = await requireActor();
  if (session === null) return;

  const context = capabilityContext(session, await headers());
  const result = archived
    ? await invoke(archiveWorkspace, context, { workspaceId })
    : await invoke(restoreWorkspace, context, { workspaceId });

  if (!result.ok) {
    throw new Error(`[workspace] the lifecycle change was refused: ${result.error}`);
  }

  revalidatePath(routes.workspace(workspaceId));
  revalidatePath(routes.workspaces);
}
