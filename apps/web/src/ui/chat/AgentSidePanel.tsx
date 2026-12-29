"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@konopskidev/ui/components/tabs";
import { MessageSquareText, MessagesSquare, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import type { ChatSurfaceContext } from "./chat-context";
import { runWorkspaceIdOf } from "./chat-context";
import { ChatPanel } from "./ChatPanel";

import { CommentsPanel } from "@/src/ui/comments/CommentsPanel";

type Person = { userId: string; name: string; image: string | null } | null;

export function AgentSidePanel({
  context,
  children,
  workspaceId,
  person,
}: {
  context: ChatSurfaceContext | null;
  children: ReactNode;
  workspaceId?: string | null;
  person?: Person;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<"chat" | "comments">("chat");
  const resolvedWorkspaceId = workspaceId ?? runWorkspaceIdOf(context);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col lg:flex-row">
      <div data-testid="page-content" className="min-h-0 min-w-0 flex-1 lg:overflow-y-auto">
        {children}
      </div>

      <aside
        aria-label="Agent"
        className={
          collapsed
            ? "flex w-full shrink-0 flex-col border-t border-border lg:h-full lg:w-12 lg:border-s lg:border-t-0"
            : "flex h-[70dvh] w-full shrink-0 flex-col border-t border-border lg:h-full lg:w-96 lg:border-s lg:border-t-0"
        }
      >
        <header className="flex items-center gap-2 border-b border-border px-2 py-1">
          {collapsed ? (
            <span className="sr-only">Agent</span>
          ) : (
            <h2 className="mr-auto pl-1 text-sm font-semibold">Agent</h2>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={collapsed ? "Expand agent panel" : "Collapse agent panel"}
            onClick={() => setCollapsed((current) => !current)}
          >
            {collapsed ? <PanelRightOpen /> : <PanelRightClose />}
          </Button>
        </header>

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value === "comments" ? "comments" : "chat")}
          className={collapsed ? "hidden" : "min-h-0 flex-1 gap-0"}
        >
          <TabsList className="w-full justify-start rounded-none border-b border-border bg-transparent px-2">
            <TabsTrigger value="chat" data-testid="chat-tab" className="flex-none px-2">
              <MessagesSquare className="size-4" />
              Chat
            </TabsTrigger>
            <TabsTrigger value="comments" data-testid="comments-tab" className="flex-none px-2">
              <MessageSquareText className="size-4" />
              Comments
            </TabsTrigger>
          </TabsList>

          <TabsContent
            forceMount
            value="chat"
            className="min-h-0 flex-1 flex-col p-3 data-[state=active]:flex data-[state=inactive]:hidden"
          >
            <ChatPanel context={context} />
          </TabsContent>

          <TabsContent
            forceMount
            value="comments"
            className="min-h-0 flex-1 overflow-y-auto p-3 space-y-6 data-[state=inactive]:hidden"
          >
            {resolvedWorkspaceId !== null ? (
              <>
                <section aria-label="Document comments" className="space-y-2">
                  <h3 className="text-sm font-semibold">Document comments</h3>
                  <CommentsPanel
                    workspaceId={resolvedWorkspaceId}
                    surface="document"
                    currentUser={person ?? null}
                  />
                </section>
                <section aria-label="Canvas comments" className="space-y-2">
                  <h3 className="text-sm font-semibold">Canvas comments</h3>
                  <CommentsPanel
                    workspaceId={resolvedWorkspaceId}
                    surface="canvas"
                    currentUser={person ?? null}
                  />
                </section>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Open a workspace to see comments.</p>
            )}
          </TabsContent>
        </Tabs>
      </aside>
    </div>
  );
}
