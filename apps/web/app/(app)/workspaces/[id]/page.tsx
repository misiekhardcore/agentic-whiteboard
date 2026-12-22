import { Alert, AlertDescription, AlertTitle } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Card } from "@konopskidev/ui/components/card";
import { Input } from "@konopskidev/ui/components/input";
import { WORKSPACE_NAME_MAX } from "@v2/capabilities";
import { CHANGE_KEYS } from "@v2/contracts";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CanvasBoard } from "./_components/CanvasBoardMount";
import { DeleteWorkspaceForm } from "./_components/DeleteWorkspaceForm";
import { DocEditor } from "./_components/DocEditor";
import { DocNotice } from "./_components/DocNotice";
import { setArchivedAction, updateWorkspaceAction } from "./actions";

import { routes, signInPath } from "@/src/routes";
import { readAgentHealth } from "@/src/server/agent-health";
import { probeCanvasService, resolveCanvasService } from "@/src/server/canvas-service";
import { probeDocService, resolveDocService } from "@/src/server/doc-service";
import { requireActor } from "@/src/server/identity/actor";
import { loadWorkspaceView } from "@/src/server/workspace-view";
import type { WorkspaceView } from "@/src/server/workspace-view";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";
import { AgentSidePanel } from "@/src/ui/chat/AgentSidePanel";
import { CanvasActions } from "@/src/ui/chat/CanvasActions";

export const dynamic = "force-dynamic";

type ViewState = WorkspaceView | { state: "unavailable"; message: string };

export default async function WorkspacePage(props: PageProps<"/workspaces/[id]">) {
  const { id } = await props.params;

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.workspace(id)));

  const docService = resolveDocService();
  const canvasService = resolveCanvasService();

  const viewPromise = loadWorkspaceView(id, session, await headers()).catch((): ViewState => ({
    state: "unavailable",
    message: "The workspace could not be read.",
  }));

  const [view, agent, docServiceUp, canvasServiceUp] = await Promise.all([
    viewPromise,
    readAgentHealth(),
    probeDocService(docService),
    probeCanvasService(canvasService),
  ]);

  if (view.state === "refused" && view.code === "not-found") notFound();

  const agentContext =
    view.state === "ready" ? { workspaceId: id, workspaceName: view.title } : null;
  const agentLine = agent.status === "up" ? `up · ${agent.service}` : `down · ${agent.detail}`;

  return (
    <CanvasActions workspaceId={id}>
      <RefreshOnChanges keys={[CHANGE_KEYS.workspace(id)]} />
      <AgentSidePanel context={agentContext}>
        <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-4 py-8 sm:px-6 lg:py-12">
          {view.state === "ready" && (
            <>
              <header className="stack border-b border-border pb-6">
                <div className="stack-tight.5">
                  <Link
                    href={routes.workspaces}
                    className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                  >
                    ← All workspaces
                  </Link>
                  <h1 className="font-display text-h1">{view.title}</h1>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {view.revision === null && (
                    <Badge variant="destructive">Document service unavailable</Badge>
                  )}

                  <form
                    action={updateWorkspaceAction.bind(null, id)}
                    className="flex items-center gap-2"
                  >
                    <Input
                      key={view.title}
                      name="name"
                      defaultValue={view.title}
                      aria-label="Workspace name"
                      maxLength={WORKSPACE_NAME_MAX}
                      required
                      disabled={view.readOnly}
                      className="h-8 w-44"
                    />
                    <Button type="submit" variant="outline" size="sm" disabled={view.readOnly}>
                      Rename
                    </Button>
                  </form>

                  <form action={setArchivedAction.bind(null, id, !view.readOnly)}>
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      data-testid="workspace-archive"
                    >
                      {view.readOnly ? "Restore workspace" : "Archive workspace"}
                    </Button>
                  </form>

                  <DeleteWorkspaceForm workspaceId={id} name={view.title} />
                </div>
              </header>

              <div className="stack pt-6">
                {!!view.readOnly && (
                  <Alert variant="destructive" className="banner">
                    <AlertTitle>This workspace is archived</AlertTitle>
                    <AlertDescription>
                      The document stays readable, but the room refuses every write until the
                      workspace is restored.
                    </AlertDescription>
                  </Alert>
                )}

                <section aria-label="Document">
                  <Card className="doc-shell overflow-hidden p-0">
                    {docService !== null && docServiceUp ? (
                      <DocEditor workspaceId={id} readOnly={view.readOnly} />
                    ) : (
                      <DocNotice
                        title="The document is unavailable"
                        description="This deployment has no document service running. Everything else in this workspace still works."
                      />
                    )}
                  </Card>
                </section>

                <section aria-label="Canvas">
                  <Card className="doc-shell overflow-hidden p-0">
                    {canvasService !== null && canvasServiceUp ? (
                      <CanvasBoard workspaceId={id} readOnly={view.readOnly} />
                    ) : (
                      <DocNotice
                        title="The canvas is unavailable"
                        description="This deployment has no canvas service running. Everything else in this workspace still works."
                      />
                    )}
                  </Card>
                </section>
              </div>
            </>
          )}
          {view.state !== "ready" && (
            <>
              <header className="stack-tight.5 border-b border-border pb-6">
                <Link
                  href={routes.workspaces}
                  className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                >
                  ← All workspaces
                </Link>
                <h1 className="font-display text-h1">Unavailable</h1>
              </header>
              <p className="pt-6 text-muted-foreground">{view.message}</p>
            </>
          )}

          <footer className="mt-10 stack-tight border-t border-border pt-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>Agent service</span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className={
                  agent.status === "up"
                    ? "size-2 rounded-full bg-success"
                    : "size-2 rounded-full bg-destructive"
                }
              />
              {agentLine}
            </span>
          </footer>
        </div>
      </AgentSidePanel>
    </CanvasActions>
  );
}
