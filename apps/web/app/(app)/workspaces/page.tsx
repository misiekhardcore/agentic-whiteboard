import { Button } from "@konopskidev/ui/components/button";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { createWorkspaceAction } from "./actions";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { activityLabel } from "@/src/ui/workspaces/activityLabel";
import { WORKSPACE_STATUS_LABELS } from "@/src/ui/workspaces/statusLabels";
import { WorkspaceIndex } from "@/src/ui/workspaces/WorkspaceIndex";

export const metadata: Metadata = { title: "Workspaces" };
export const dynamic = "force-dynamic";

/**
 * The index: one capability's read, ordered by last activity, with each
 * workspace's stage, surfaces, preview and newest touch. Search and the empty
 * result live in the client list; creating a blank workspace is a server action
 * that lands in the workspace it wrote.
 */
export default async function WorkspacesPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const workspaces = await loadWorkspaceIndex(session);
  const now = new Date();
  const cards = workspaces.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    statusLabel: WORKSPACE_STATUS_LABELS[workspace.status],
    surfaces: workspace.surfaces,
    lastActivity: activityLabel(workspace.lastActivityAt, now),
    touchedBy: workspace.touchedBy,
  }));

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      {/* The page shows the workspaces dataset; a broadcast re-reads it. */}
      <RefreshOnChanges keys={[CHANGE_KEYS.workspaces]} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
            {session.account.name}
          </p>
          <h1 className="font-display text-h1">Workspaces</h1>
          <p className="text-sm text-muted-foreground">
            Everything your account is working on, newest activity first.
          </p>
        </div>

        <form action={createWorkspaceAction}>
          <Button type="submit">New workspace</Button>
        </form>
      </header>

      {cards.length === 0 ? (
        <div className="card flex flex-col items-start gap-3 p-8">
          <h2 className="font-display text-h2">No workspaces yet</h2>
          <p className="text-sm text-muted-foreground">
            Create a blank workspace and it opens straight away, ready for its document.
          </p>
          <form action={createWorkspaceAction}>
            <Button type="submit">Create your first workspace</Button>
          </form>
        </div>
      ) : (
        <WorkspaceIndex workspaces={cards} />
      )}
    </section>
  );
}
