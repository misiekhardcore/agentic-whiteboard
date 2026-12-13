import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { AgentSidePanel } from "@/src/ui/chat/AgentSidePanel";
import { toWorkspaceCard } from "@/src/ui/workspaces/toWorkspaceCard";
import { WorkspaceCard } from "@/src/ui/workspaces/WorkspaceCard";
import { WorkspaceCardMenu } from "@/src/ui/workspaces/WorkspaceCardMenu";

export const metadata: Metadata = { title: "Archived workspaces" };

export default async function ArchivedWorkspacesPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspacesArchive));

  const workspaces = await loadWorkspaceIndex(session, { includeArchived: true });
  const now = new Date();
  const cards = workspaces
    .filter((workspace) => workspace.archivedAt !== null)
    .map((workspace) => toWorkspaceCard(workspace, now));

  return (
    <AgentSidePanel context={null}>
      <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
        <RefreshOnChanges keys={[CHANGE_KEYS.workspaces]} />

        <header className="flex flex-col gap-1">
          <Link
            href={routes.workspaces}
            className="text-xs text-muted-foreground underline-offset-4 hover:underline"
          >
            ← All workspaces
          </Link>
          <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
            {session.account.name}
          </p>
          <h1 className="font-display text-h1">Archived workspaces</h1>
          <p className="text-sm text-muted-foreground">
            Workspaces your account has archived, newest activity first. Opening one keeps it
            read-only until someone restores it.
          </p>
        </header>

        {cards.length === 0 ? (
          <div className="card flex flex-col items-start gap-3 p-8">
            <h2 className="font-display text-h2">Nothing archived yet</h2>
            <p className="text-sm text-muted-foreground">
              Archived workspaces land here when someone archives one from its page.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {cards.map((workspace) => (
              <WorkspaceCard
                key={workspace.id}
                workspace={workspace}
                menu={<WorkspaceCardMenu workspace={workspace} />}
              />
            ))}
          </ul>
        )}
      </section>
    </AgentSidePanel>
  );
}
