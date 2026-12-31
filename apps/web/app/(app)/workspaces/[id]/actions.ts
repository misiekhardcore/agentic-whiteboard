"use server";

import {
  archiveWorkspace,
  deleteWorkspace,
  invoke,
  restoreWorkspace,
  updateWorkspace,
  workspaceShareCreate,
  workspaceShareRevoke,
} from "@v2/capabilities";
import { refusalError } from "@v2/http/app";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";
import { shareLinkView } from "@/src/server/workspace-share";
import type { WorkspaceShareLink } from "@/src/server/workspace-share";

export type ShareActionResult =
  { ok: true; link: WorkspaceShareLink | null } | { ok: false; error: string };

export async function setArchivedAction(workspaceId: string, archived: boolean): Promise<void> {
  const session = await requireActor();
  if (session === null) return;

  const context = capabilityContext(session, await headers());
  const result = archived
    ? await invoke(archiveWorkspace, context, { workspaceId })
    : await invoke(restoreWorkspace, context, { workspaceId });

  if (!result.ok) {
    throw refusalError(result);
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
    throw refusalError(result);
  }

  revalidatePath(routes.workspaces);
  redirect(routes.workspaces);
}

export async function createWorkspaceShareLinkAction(
  workspaceId: string,
): Promise<ShareActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to share this workspace." };

  const result = await invoke(workspaceShareCreate, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true, link: shareLinkView(result.link) };
}

export async function revokeWorkspaceShareLinkAction(
  workspaceId: string,
): Promise<ShareActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to share this workspace." };

  const result = await invoke(workspaceShareRevoke, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(routes.workspace(workspaceId));
  return { ok: true, link: null };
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
    throw refusalError(result);
  }

  revalidatePath(routes.workspace(workspaceId));
  revalidatePath(routes.workspaces);
}
