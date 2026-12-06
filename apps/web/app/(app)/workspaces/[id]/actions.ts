"use server";

import { archiveWorkspace, invoke, restoreWorkspace } from "@v2/capabilities";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { routes } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

/**
 * A person archiving or restoring their own workspace. Approval gates agent
 * calls, never people: this is the same capability the agent's tool calls, and
 * the person's own click is the decision, so it lands without a card.
 */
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
