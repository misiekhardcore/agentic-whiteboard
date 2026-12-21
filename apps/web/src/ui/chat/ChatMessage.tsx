"use client";

import { Checkpoint } from "@konopskidev/ui/components/ai/checkpoint";
import { Message, MessageContent } from "@konopskidev/ui/components/ai/message";
import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Sources, sourceItemsOf } from "@konopskidev/ui/components/ai/sources";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import { MessageGroup } from "@konopskidev/ui/components/message";
import { CHAT_BRANCH_MARKER } from "@v2/contracts";
import type { AgentApprovalView, ApprovalDecision } from "@v2/contracts";
import { isToolUIPart } from "ai";
import type { UIMessage } from "ai";

import { actionTextOf } from "./agent-transcript";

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
  approvals,
  onDecide,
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
  approvals?: readonly AgentApprovalView[];
  onDecide?: (approval: AgentApprovalView, decision: ApprovalDecision) => void | Promise<void>;
}) {
  const mine = message.role === "user";
  const sources = sourceItemsOf(message);
  const actionText = actionTextOf(message);
  const canEdit = mine && !copied && !branching;
  const onCopy = actionText.length > 0 ? copyMessage : undefined;
  const onReadAloud =
    actionText.length > 0 && onRead !== undefined
      ? () => (speaking ? onStop?.() : onRead(message))
      : undefined;
  const onRegenerate = !(onRetry === undefined || copied) ? onRetry : undefined;
  const editMessage = onEdit === undefined || !canEdit ? undefined : () => onEdit(message);
  const onBranchMessage = onBranch === undefined ? undefined : () => onBranch(message);

  return (
    <MessageGroup className="w-full">
      <Message from={message.role}>
        <MessageContent>
          {!!forkPoint && <Checkpoint label={CHAT_BRANCH_MARKER} data-testid="branch-marker" />}

          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? part.text : <Response key={index} part={part} />;
            }

            if (part.type === "reasoning") {
              return <Reasoning key={index} part={part} />;
            }

            if (isToolUIPart(part)) {
              const approval = approvals?.find(
                (candidate) => candidate.toolCallId === part.toolCallId,
              );
              if (approval === undefined) return <Tool key={index} part={part} />;

              return (
                <Tool
                  key={index}
                  part={part}
                  approvalUnavailable={approval.unavailableReason ?? undefined}
                  onApprove={() => onDecide?.(approval, { decision: "approve" })}
                  onDeny={({ reason }) => {
                    const note = reason?.trim() ?? "";
                    return onDecide?.(
                      approval,
                      note.length === 0 ? { decision: "reject" } : { decision: "revise", note },
                    );
                  }}
                  labels={{
                    decline: "Reject",
                    reason: "What should the agent change? (optional)",
                    reasonPlaceholder: "A note asks the agent to propose a different change",
                  }}
                />
              );
            }

            return null;
          })}

          {sources.length > 0 && <Sources sources={sources} />}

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
