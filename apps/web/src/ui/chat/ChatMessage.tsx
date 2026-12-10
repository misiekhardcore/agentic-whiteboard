"use client";

import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import type { MessageActionsProps } from "@konopskidev/ui/components/ai/message-actions";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import type { ToolPart } from "@konopskidev/ui/components/ai/tool";
import { Bubble, BubbleContent } from "@konopskidev/ui/components/bubble";
import { Button } from "@konopskidev/ui/components/button";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageGroup,
} from "@konopskidev/ui/components/message";
import { CHAT_BRANCH_MARKER } from "@v2/contracts";
import type { UIMessage } from "ai";
import { GitBranch, RotateCcw } from "lucide-react";

import { actionTextOf } from "./agent-transcript";

function isToolPart(part: UIMessage["parts"][number]): part is ToolPart {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

async function copyMessage(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

const copyAction = copyMessage as unknown as MessageActionsProps["onCopy"];

function readAloud(value: string): void {
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(value));
}

export function ChatMessage({
  message,
  branching = false,
  copied = false,
  editing = false,
  forkPoint = false,
  onBranch,
  onEdit,
  onRetry,
}: {
  message: UIMessage;
  copied?: boolean;
  forkPoint?: boolean;
  editing?: boolean;
  branching?: boolean;
  onBranch?: (message: UIMessage) => void;
  onEdit?: (message: UIMessage) => void;
  onRetry?: () => void;
}) {
  const mine = message.role === "user";
  const actionText = actionTextOf(message);
  const canEdit = mine && !copied && !branching;

  return (
    <Message align={mine ? "end" : "start"}>
      <MessageContent>
        {forkPoint ? (
          <p className="text-xs text-muted-foreground" data-testid="branch-marker">
            {CHAT_BRANCH_MARKER}
          </p>
        ) : null}

        <MessageGroup className="w-full">
          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? (
                <Bubble key={index}>
                  <BubbleContent>{part.text}</BubbleContent>
                </Bubble>
              ) : (
                <Response key={index} part={part} />
              );
            }

            if (part.type === "reasoning") {
              return <Reasoning key={index} part={part} />;
            }

            if (isToolPart(part)) {
              return <Tool key={index} part={part} />;
            }

            return null;
          })}
        </MessageGroup>

        {actionText.length === 0 && onRetry === undefined && onBranch === undefined ? null : (
          <MessageFooter>
            {actionText.length === 0 ? null : (
              <MessageActions
                copyValue={actionText}
                onCopy={copyAction}
                onReadAloud={mine ? undefined : () => readAloud(actionText)}
                onEdit={onEdit === undefined || !canEdit ? undefined : () => onEdit(message)}
                aria-pressed={editing}
              />
            )}

            {onRetry === undefined || copied ? null : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label="Retry this reply"
                disabled={branching}
                onClick={onRetry}
              >
                <RotateCcw aria-hidden />
              </Button>
            )}

            {onBranch === undefined ? null : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label="Branch this conversation into a new chat"
                disabled={branching}
                onClick={() => onBranch(message)}
              >
                <GitBranch aria-hidden />
              </Button>
            )}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}
