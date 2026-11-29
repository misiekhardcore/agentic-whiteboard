"use server";

import { createWorkspace, invoke } from "@v2/capabilities";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

/**
 * The blank create the index offers. It authenticates, delegates to the
 * capability and lands in the workspace it wrote; the conversion run has its own
 * path, and an agent is not a caller of this one.
 */
export async function createWorkspaceAction(): Promise<void> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const result = await invoke(createWorkspace, capabilityContext(session, await headers()), {});

  if (!result.ok) {
    throw new Error(`[workspace] the blank create was refused: ${result.error}`);
  }

  redirect(routes.workspace(result.workspace.id));
}
