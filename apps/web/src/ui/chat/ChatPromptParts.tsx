"use client";

import { Button } from "@konopskidev/ui/components/button";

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

export function ExampleChips({
  prompts,
  onPick,
}: {
  prompts: readonly string[];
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
          onClick={() => onPick(prompt)}
        >
          {prompt}
        </Button>
      ))}
    </div>
  );
}
