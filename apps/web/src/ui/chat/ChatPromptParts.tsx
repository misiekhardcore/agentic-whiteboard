"use client";

import { Button } from "@konopskidev/ui/components/button";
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
    <p data-testid="chat-empty" className="text-sm text-muted-foreground">
      {emptyChatSentence(context)}
    </p>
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

export function ExampleChips({
  prompts,
  disabled = false,
  onPick,
}: {
  prompts: readonly string[];
  disabled?: boolean;
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {prompts.map((prompt) => (
        <Button
          key={prompt}
          type="button"
          variant="outline"
          size="xs"
          disabled={disabled}
          onClick={() => onPick(prompt)}
        >
          {prompt}
        </Button>
      ))}
    </div>
  );
}
