import { Button } from "@konopskidev/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { createWorkspaceAction } from "../workspaces/actions";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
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
      <section className="topo-bg">
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-4 pt-14 pb-12 sm:px-6 lg:pt-20">
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
              {session.account.name}
            </p>
            <h1 className="font-display text-h1">What are we planning today?</h1>
            <p className="max-w-xl text-sm text-muted-foreground">
              Describe what you want to work on. The agent can set up the workspace, or tell you
              where to do it yourself.
            </p>
          </div>

          <div className="h-[32rem] w-full">
            <ChatPanel context={null} examples={EXAMPLE_PROMPTS} />
          </div>
        </div>
      </section>

      <section
        aria-label={`Latest in ${session.account.name}`}
        className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-10 sm:px-6"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-display text-h2">Latest in {session.account.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <form action={createWorkspaceAction}>
              <Button type="submit" size="sm">
                New workspace
              </Button>
            </form>
            <Button asChild variant="ghost" size="sm">
              <Link href={routes.workspaces}>All workspaces</Link>
            </Button>
          </div>
        </header>

        {recent.length === 0 ? (
          <div className="card flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Nothing yet.</p>
            <p>
              Describe a project to the agent, or{" "}
              <Link className="underline underline-offset-4" href={routes.workspaces}>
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
