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
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";
import type { FormState } from "@/src/ui/forms/formState";

export type ShareFormState = FormState<{
  workspaceId: string;
  link: WorkspaceShareLink | null;
}>;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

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
  _previous: ShareFormState,
  formData: FormData,
): Promise<ShareFormState> {
  const workspaceId = field(formData, "workspaceId");
  const values = { workspaceId, link: null };
  const session = await requireActor();
  if (session === null) return failedFormState(values, "Sign in to share this workspace.");

  const result = await invoke(workspaceShareCreate, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) return failedFormState(values, result.error, result.fieldErrors);

  revalidatePath(routes.workspace(workspaceId));
  return initialFormState({ workspaceId, link: shareLinkView(result.link) });
}

export async function revokeWorkspaceShareLinkAction(
  _previous: ShareFormState,
  formData: FormData,
): Promise<ShareFormState> {
  const workspaceId = field(formData, "workspaceId");
  const values = { workspaceId, link: null };
  const session = await requireActor();
  if (session === null) return failedFormState(values, "Sign in to share this workspace.");

  const result = await invoke(workspaceShareRevoke, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) return failedFormState(values, result.error, result.fieldErrors);

  revalidatePath(routes.workspace(workspaceId));
  return initialFormState({ workspaceId, link: null });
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
