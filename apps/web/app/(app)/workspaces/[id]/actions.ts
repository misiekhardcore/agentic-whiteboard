"use server";

import {
  archiveWorkspace,
  deleteWorkspace,
  invoke,
  restoreWorkspace,
  updateWorkspace,
} from "@v2/capabilities";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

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

export async function deleteWorkspaceAction(workspaceId: string): Promise<void> {
  const session = await requireActor();
  if (session === null) return;

  const result = await invoke(deleteWorkspace, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) {
    throw new Error(`[workspace] the delete was refused: ${result.error}`);
  }

  revalidatePath(routes.workspaces);
  redirect(routes.workspaces);
}

export async function updateWorkspaceAction(
  workspaceId: string,
  formData: FormData,
): Promise<void> {
  const session = await requireActor();
  if (session === null) return;

  const raw = formData.get("name");
  const name = typeof raw === "string" ? raw.trim() : "";
  const result = await invoke(updateWorkspace, capabilityContext(session, await headers()), {
    workspaceId,
    name,
  });

  if (!result.ok) {
    throw new Error(`[workspace] the rename was refused: ${result.error}`);
  }

  revalidatePath(routes.workspace(workspaceId));
  revalidatePath(routes.workspaces);
}
