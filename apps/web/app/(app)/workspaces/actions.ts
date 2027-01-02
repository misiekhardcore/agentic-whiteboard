"use server";

import {
  archiveWorkspace,
  createWorkspace,
  deleteWorkspace,
  invoke,
  moveWorkspace,
  restoreWorkspace,
} from "@v2/capabilities";
import { isWorkspaceStatus } from "@v2/contracts";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";
import type { FormState } from "@/src/ui/forms/formState";

export type CardActionResult = { ok: true } | { ok: false; error: string };

export type CreateWorkspaceFormState = FormState<{
  name: string;
  description: string;
  workspaceId: string | null;
}>;

export async function createWorkspaceAction(
  _previous: CreateWorkspaceFormState,
  formData: FormData,
): Promise<CreateWorkspaceFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const rawName = formData.get("name");
  const rawDescription = formData.get("description");
  const name = typeof rawName === "string" ? rawName.trim() : "";
  const description = typeof rawDescription === "string" ? rawDescription.trim() : "";
  const values = { name, description, workspaceId: null };

  if (name === "") {
    return failedFormState(values, "Give the workspace a name.");
  }

  const result = await invoke(createWorkspace, capabilityContext(session, await headers()), {
    name,
    description,
  });

  if (!result.ok) {
    return failedFormState(
      values,
      `The workspace could not be created: ${result.error}.`,
      result.fieldErrors,
    );
  }

  revalidatePath(routes.workspaces);
  return initialFormState({ name, description, workspaceId: result.workspace.id });
}

export async function moveWorkspaceAction(input: {
  workspaceId: string;
  status: string;
  previousId?: string | null;
  nextId?: string | null;
}): Promise<CardActionResult> {
  if (!isWorkspaceStatus(input.status)) {
    return { ok: false, error: "That column is not a stage." };
  }

  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to move a workspace." };

  const result = await invoke(moveWorkspace, capabilityContext(session, await headers()), {
    workspaceId: input.workspaceId,
    status: input.status,
    previousId: input.previousId ?? null,
    nextId: input.nextId ?? null,
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(routes.workspaces);
  return { ok: true };
}

export async function setWorkspaceArchivedAction(
  workspaceId: string,
  archived: boolean,
): Promise<CardActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to change a workspace." };

  const context = capabilityContext(session, await headers());
  const result = archived
    ? await invoke(archiveWorkspace, context, { workspaceId })
    : await invoke(restoreWorkspace, context, { workspaceId });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(routes.workspaces);
  revalidatePath(routes.workspacesArchive);
  revalidatePath(routes.workspace(workspaceId));
  return { ok: true };
}

export async function deleteWorkspaceCardAction(workspaceId: string): Promise<CardActionResult> {
  const session = await requireActor();
  if (session === null) return { ok: false, error: "Sign in to delete a workspace." };

  const result = await invoke(deleteWorkspace, capabilityContext(session, await headers()), {
    workspaceId,
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(routes.workspaces);
  revalidatePath(routes.workspacesArchive);
  return { ok: true };
}
