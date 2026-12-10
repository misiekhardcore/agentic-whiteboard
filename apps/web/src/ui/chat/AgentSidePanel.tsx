"use client";

import { Button } from "@konopskidev/ui/components/button";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import type { ChatSurfaceContext } from "./chat-context";
import { ChatPanel } from "./ChatPanel";

export function AgentSidePanel({
  context,
  children,
}: {
  context: ChatSurfaceContext | null;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col lg:flex-row">
      <div className="min-w-0 flex-1">{children}</div>

      <aside
        aria-label="Agent"
        className={
          collapsed
            ? "flex w-full shrink-0 flex-col border-t border-border lg:sticky lg:top-0 lg:h-[calc(100svh-var(--app-header-height))] lg:w-12 lg:border-s lg:border-t-0"
            : "flex h-[70dvh] w-full shrink-0 flex-col border-t border-border lg:sticky lg:top-0 lg:h-[calc(100svh-var(--app-header-height))] lg:w-96 lg:border-s lg:border-t-0"
        }
      >
        <header className="flex items-center justify-end gap-2 border-b border-border px-2 py-1">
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

        <div className={collapsed ? "hidden" : "flex min-h-0 flex-1 flex-col p-3"}>
          <ChatPanel context={context} />
        </div>
      </aside>
    </div>
  );
}
