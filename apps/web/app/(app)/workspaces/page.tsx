import { Alert, AlertDescription, AlertTitle } from "@konopskidev/ui/components/alert";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CreateWorkspaceDialog } from "../_components/create-workspace-dialog";

import { routes, signInPath } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceIndex } from "@/src/server/workspace-index";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { AgentSidePanel } from "@/src/ui/chat/AgentSidePanel";
import { toWorkspaceCard } from "@/src/ui/workspaces/toWorkspaceCard";
import { WorkspaceIndex } from "@/src/ui/workspaces/WorkspaceIndex";

export const metadata: Metadata = { title: "Workspaces" };

export default async function WorkspacesPage() {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspaces));

  const [workspaces, billing] = await Promise.all([
    loadWorkspaceIndex(session),
    loadBillingView(session),
  ]);
  const now = new Date();
  const cards = workspaces.map((workspace) => toWorkspaceCard(workspace, now));
  const allowance = billing?.workspaces ?? null;
  const full =
    allowance !== null && allowance.limit !== null && allowance.used >= allowance.limit
      ? { used: allowance.used, limit: allowance.limit }
      : null;

  return (
    <AgentSidePanel context={null}>
      <section className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6">
        <RefreshOnChanges keys={[CHANGE_KEYS.workspaces]} />
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="stack-tight">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
              {session.organization.name}
            </p>
            <h1 className="font-display text-h1">Workspaces</h1>
            <p className="text-sm text-muted-foreground">
              Everything your organization is working on, newest activity first.
            </p>
          </div>

          <CreateWorkspaceDialog>New workspace</CreateWorkspaceDialog>
        </header>

        {full !== null && billing !== null && (
          <Alert>
            <AlertTitle>This organization is at its workspace limit</AlertTitle>
            <AlertDescription>
              {full.used} of {full.limit} workspaces are in use on the {billing.plan.name} plan.
              Archive a workspace to free a slot, or{" "}
              <Link href={routes.dashboardBilling} className="font-medium underline">
                upgrade
              </Link>{" "}
              for more.
            </AlertDescription>
          </Alert>
        )}

        {cards.length === 0 ? (
          <div className="card flex flex-col items-start gap-3 p-8">
            <h2 className="font-display text-h2">No workspaces yet</h2>
            <p className="text-sm text-muted-foreground">
              Create a workspace and it opens straight away, ready for its document.
            </p>
            <CreateWorkspaceDialog>Create your first workspace</CreateWorkspaceDialog>
          </div>
        ) : (
          <WorkspaceIndex workspaces={cards} />
        )}
      </section>
    </AgentSidePanel>
  );
}
