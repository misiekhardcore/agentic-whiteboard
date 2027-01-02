import { Card } from "@konopskidev/ui/components/card";
import { notFound } from "next/navigation";

import { CanvasBoard } from "@/app/(app)/workspaces/[id]/_components/CanvasBoardMount";
import { DocEditor } from "@/app/(app)/workspaces/[id]/_components/DocEditor";
import { DocNotice } from "@/app/(app)/workspaces/[id]/_components/DocNotice";
import { SiteHeader } from "@/app/_components/landing/site-header";
import { Providers } from "@/app/providers";
import { probeCanvasService, resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { probeDocService, resolveDocService } from "@/src/server/doc-service";
import { ContentAccessProvider } from "@/src/ui/content/ContentAccessContext";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shared workspace",
  robots: { index: false, follow: false },
};

export default async function SharedWorkspacePage(props: PageProps<"/share/[token]">) {
  const { token } = await props.params;
  const workspace = await getDependencies().shares.resolve(token);
  if (workspace === null) notFound();

  const docService = resolveDocService();
  const canvasService = resolveCanvasService();
  const [docServiceUp, canvasServiceUp] = await Promise.all([
    probeDocService(docService),
    probeCanvasService(canvasService),
  ]);

  return (
    <Providers>
      <ContentAccessProvider access={{ kind: "share", workspaceId: workspace.id, token }}>
        <div className="flex min-h-svh flex-col">
          <SiteHeader />
          <main className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12">
            <header className="stack border-b border-border pb-6">
              <p className="text-sm text-muted-foreground" data-testid="shared-view-line">
                This is a shared view of a workspace and is read-only.
              </p>
              <h1 className="font-display text-h1 break-words [overflow-wrap:anywhere]">
                {workspace.name}
              </h1>
            </header>

            <section aria-label="Document">
              <Card className="doc-shell overflow-hidden p-0">
                {docService !== null && docServiceUp ? (
                  <DocEditor documentName={workspace.name} />
                ) : (
                  <DocNotice
                    title="The document is unavailable"
                    description="The document service is not running right now."
                  />
                )}
              </Card>
            </section>

            <section aria-label="Canvas">
              <Card className="doc-shell overflow-hidden p-0">
                {canvasService !== null && canvasServiceUp ? (
                  <CanvasBoard />
                ) : (
                  <DocNotice
                    title="The canvas is unavailable"
                    description="The canvas service is not running right now."
                  />
                )}
              </Card>
            </section>
          </main>
        </div>
      </ContentAccessProvider>
    </Providers>
  );
}
