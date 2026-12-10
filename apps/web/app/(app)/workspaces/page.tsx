import { Button } from "@konopskidev/ui/components/button";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { createWorkspaceAction } from "./actions";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { ChatPanel } from "@/src/ui/chat/ChatPanel";
import { toWorkspaceCard } from "@/src/ui/workspaces/toWorkspaceCard";
import { WorkspaceIndex } from "@/src/ui/workspaces/WorkspaceIndex";

export const metadata: Metadata = { title: "Workspaces" };

export default async function WorkspacesPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const workspaces = await loadWorkspaceIndex(session);
  const now = new Date();
  const cards = workspaces.map((workspace) => toWorkspaceCard(workspace, now));

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6">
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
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
        </div>

        <aside
          aria-label="Agent"
          className="flex h-[60dvh] min-h-0 flex-col lg:sticky lg:top-4 lg:h-[calc(100svh-var(--app-header-height)-2rem)]"
        >
          <ChatPanel context={null} />
        </aside>
      </div>
    </section>
  );
}
