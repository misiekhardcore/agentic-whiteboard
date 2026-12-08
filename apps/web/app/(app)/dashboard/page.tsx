import { Button } from "@konopskidev/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@konopskidev/ui/components/card";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AgentPanel } from "../workspaces/[id]/_components/AgentPanel";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { activityLabel } from "@/src/ui/workspaces/activityLabel";
import { WORKSPACE_STATUS_LABELS } from "@/src/ui/workspaces/statusLabels";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboard));

  const workspaces = await loadWorkspaceIndex(session);
  const recent = workspaces.slice(0, 6);
  const now = new Date();

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          {session.account.name}
        </p>
        <h1 className="font-display text-h1">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Describe what you want to work on. The agent can set up the workspace, or tell you where
          to do it yourself.
        </p>
      </header>

      <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Recent workspaces</CardTitle>
              <Button asChild variant="ghost" size="sm">
                <Link href={routes.workspaces}>All workspaces</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nothing yet. Describe a project to the agent, or{" "}
                  <Link className="underline underline-offset-4" href={routes.workspaces}>
                    create a blank workspace
                  </Link>
                  .
                </p>
              ) : (
                <ul
                  className="flex flex-col divide-y divide-border"
                  data-testid="recent-workspaces"
                >
                  {recent.map((workspace) => (
                    <li key={workspace.id}>
                      <Link
                        href={routes.workspace(workspace.id)}
                        className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 hover:underline"
                      >
                        <span className="font-medium">{workspace.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {WORKSPACE_STATUS_LABELS[workspace.status]} ·{" "}
                          {activityLabel(workspace.lastActivityAt, now)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <aside
          aria-label="Agent"
          className="flex h-[70dvh] min-h-0 flex-col lg:sticky lg:top-12 lg:h-[calc(100dvh-6rem)]"
        >
          <AgentPanel />
        </aside>
      </div>
    </section>
  );
}
