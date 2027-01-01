"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader } from "@konopskidev/ui/components/empty";
import { CHAT_BRANCH_ORIGIN } from "@v2/contracts";

import { composerContextSentence, emptyChatSentence } from "./chat-context";
import type { ChatSurfaceContext } from "./chat-context";

export function ChatContextLine({ context }: { context: ChatSurfaceContext | null }) {
  return (
    <p data-testid="chat-context" className="text-xs text-muted-foreground">
      {composerContextSentence(context)}
    </p>
  );
}

export function ChatEmptyState({ context }: { context: ChatSurfaceContext | null }) {
  return (
    <Empty data-testid="chat-empty" className="min-h-48 flex-1">
      <EmptyHeader>
        <EmptyDescription>{emptyChatSentence(context)}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function BranchOriginLink({ onOpen }: { onOpen: () => void }) {
  return (
    <Button
      type="button"
      variant="link"
      size="xs"
      className="self-start px-0 text-xs text-muted-foreground"
      onClick={onOpen}
      data-testid="branch-origin"
    >
      {CHAT_BRANCH_ORIGIN}
    </Button>
  );
}
