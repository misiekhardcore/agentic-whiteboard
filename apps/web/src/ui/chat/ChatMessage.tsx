"use client";

import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@konopskidev/ui/components/tooltip";
import { CHAT_BRANCH_MARKER } from "@v2/contracts";
import type { UIMessage } from "ai";
import { GitBranch, Square, Volume2 } from "lucide-react";

import { actionTextOf } from "./agent-transcript";

function isToolPart(part: UIMessage["parts"][number]): part is ToolPart {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

async function copyMessage(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

export function ChatMessage({
  message,
  branching = false,
  copied = false,
  editing = false,
  forkPoint = false,
  onBranch,
  onEdit,
  onRead,
  onRetry,
  onStop,
  speaking = false,
}: {
  message: UIMessage;
  copied?: boolean;
  forkPoint?: boolean;
  editing?: boolean;
  branching?: boolean;
  onBranch?: (message: UIMessage) => void;
  onEdit?: (message: UIMessage) => void;
  onRead?: (message: UIMessage) => void;
  onRetry?: () => void;
  onStop?: () => void;
  speaking?: boolean;
}) {
  const mine = message.role === "user";
  const actionText = actionTextOf(message);
  const canEdit = mine && !copied && !branching;
  const onCopy = actionText.length > 0 ? copyMessage : undefined;
  const showSpeaker = !mine && actionText.length > 0 && onRead !== undefined;
  const onRegenerate = !(onRetry === undefined || copied) ? onRetry : undefined;
  const editMessage = onEdit === undefined || !canEdit ? undefined : () => onEdit(message);

  return (
    <MessageGroup className="w-full">
      <Message align={mine ? "end" : "start"}>
        <MessageContent>
          {!!forkPoint && (
            <p className="text-xs text-muted-foreground" data-testid="branch-marker">
              {CHAT_BRANCH_MARKER}
            </p>
          )}

          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? (
                <Bubble key={index} align="end">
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

          {actionText.length > 0 &&
            !!(onRetry !== undefined || onBranch !== undefined || showSpeaker) && (
              <MessageFooter>
                <MessageActions
                  copyValue={actionText}
                  onCopy={onCopy}
                  onRegenerate={onRegenerate}
                  onEdit={editMessage}
                  aria-pressed={editing}
                />

                {!!showSpeaker && onRead !== undefined && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipContent>
                        {speaking ? "Stop reading this reply" : "Read this reply aloud"}
                      </TooltipContent>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground"
                          aria-label={
                            speaking ? "Stop reading this reply" : "Read this reply aloud"
                          }
                          aria-pressed={speaking}
                          onClick={() => (speaking ? onStop?.() : onRead(message))}
                        >
                          {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                        </Button>
                      </TooltipTrigger>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {onBranch !== undefined && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipContent>Branch this conversation into a new chat</TooltipContent>
                      <TooltipTrigger asChild>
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
                      </TooltipTrigger>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </MessageFooter>
            )}
        </MessageContent>
      </Message>
    </MessageGroup>
  );
}
