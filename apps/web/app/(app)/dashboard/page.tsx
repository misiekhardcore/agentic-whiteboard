import { Button } from "@konopskidev/ui/components/button";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CreateWorkspaceDialog } from "../_components/create-workspace-dialog";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { EXAMPLE_PROMPTS } from "@/src/ui/chat/chat-context";
import { ChatPanel } from "@/src/ui/chat/ChatPanel";
import { toWorkspaceCard } from "@/src/ui/workspaces/toWorkspaceCard";
import { WorkspaceCard } from "@/src/ui/workspaces/WorkspaceCard";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const workspaces = await loadWorkspaceIndex(session);
  const now = new Date();
  const recent = workspaces.slice(0, 6).map((workspace) => toWorkspaceCard(workspace, now));

  return (
    <>
      <RefreshOnChanges keys={[CHANGE_KEYS.workspaces]} />
      <section className="topo-bg">
        <div className="container-page max-w-6xl stack py-10">
          <div className="stack items-center">
            <p className="text-muted-foreground">Welcome, {session.organization.name}!</p>
            <h1>What are we planning today?</h1>
            <p className="text-muted-foreground">
              Describe what you want to work on. The agent can set up the workspace, or tell you
              where to do it yourself.
            </p>
          </div>
          <div className="h-192 w-full">
            <ChatPanel context={null} examples={EXAMPLE_PROMPTS} />
          </div>
        </div>
      </section>

      <section
        aria-label={`Latest in ${session.organization.name}`}
        className="container-page max-w-6xl stack py-10"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <h2>Latest in {session.organization.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <CreateWorkspaceDialog size="sm">New workspace</CreateWorkspaceDialog>
            <Button asChild variant="ghost" size="sm">
              <Link href={routes.workspaces}>All workspaces</Link>
            </Button>
          </div>
        </header>

        {recent.length === 0 ? (
          <div className="card stack p-6">
            <h4>Nothing yet.</h4>
            <p>
              Describe a project to the agent, or{" "}
              <Link className="" href={routes.workspaces}>
                create a blank workspace
              </Link>
              .
            </p>
          </div>
        ) : (
          <ul
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            data-testid="recent-workspaces"
          >
            {recent.map((workspace) => (
              <WorkspaceCard key={workspace.id} workspace={workspace} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
