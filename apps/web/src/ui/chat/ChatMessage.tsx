"use client";

import { Message, MessageContent } from "@konopskidev/ui/components/ai/message";
import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import type { ToolPart } from "@konopskidev/ui/components/ai/tool";
import { MessageGroup } from "@konopskidev/ui/components/message";
import { CHAT_BRANCH_MARKER } from "@v2/contracts";
import type { UIMessage } from "ai";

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
  const onReadAloud =
    actionText.length > 0 && onRead !== undefined
      ? () => (speaking ? onStop?.() : onRead(message))
      : undefined;
  const onRegenerate = !(onRetry === undefined || copied) ? onRetry : undefined;
  const editMessage = onEdit === undefined || !canEdit ? undefined : () => onEdit(message);
  const onBranchMessage =
    onBranch === undefined ? undefined : () => onBranch(message);

  return (
    <MessageGroup className="w-full">
      <Message from={message.role}>
        <MessageContent>
          {!!forkPoint && (
            <p className="text-xs text-muted-foreground" data-testid="branch-marker">
              {CHAT_BRANCH_MARKER}
            </p>
          )}

          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? part.text : <Response key={index} part={part} />;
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
            (onRetry !== undefined ||
              onBranch !== undefined ||
              onReadAloud !== undefined ||
              editMessage !== undefined) && (
              <MessageActions
                copyValue={actionText}
                isReading={speaking}
                onCopy={onCopy}
                onReadAloud={onReadAloud}
                onRegenerate={onRegenerate}
                onBranch={onBranchMessage}
                branching={branching}
                onEdit={editMessage}
                aria-pressed={editing}
              />
            )}
        </MessageContent>
      </Message>
    </MessageGroup>
  );
}
