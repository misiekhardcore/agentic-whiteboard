"use client";

import { Checkpoint } from "@konopskidev/ui/components/ai/checkpoint";
import { Message, MessageContent } from "@konopskidev/ui/components/ai/message";
import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import { Plan } from "@konopskidev/ui/components/ai/plan";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Sources, sourceItemsOf } from "@konopskidev/ui/components/ai/sources";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import { MessageGroup } from "@konopskidev/ui/components/message";
import { CHAT_BRANCH_MARKER, isRecord } from "@v2/contracts";
import type { ApprovalDecision } from "@v2/contracts";
import { isToolUIPart } from "ai";
import type { UIMessage } from "ai";

import { actionTextOf } from "./agent-transcript";
import { isPlanToolPart, planOfMessage } from "./planOfMessage";

async function copyMessage(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

function approvalUnavailableOf(part: { approval?: unknown }): string | undefined {
  const approval = part.approval;
  if (!isRecord(approval)) return undefined;

  const reason = approval.unavailableReason;
  return typeof reason === "string" && reason.length > 0 ? reason : undefined;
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
  streaming = false,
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
  streaming?: boolean;
  onDecide?: (toolCallId: string, decision: ApprovalDecision) => void | Promise<void>;
}) {
  const mine = message.role === "user";
  const plan = message.role === "assistant" ? planOfMessage(message) : null;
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
          {plan !== null && (
            <Plan
              title={plan.title}
              steps={plan.steps}
              streaming={streaming}
              defaultOpen
              labels={{ progress: "{done} of {total} done" }}
            />
          )}

          {!!forkPoint && <Checkpoint label={CHAT_BRANCH_MARKER} data-testid="branch-marker" />}

          {message.parts.map((part, index) => {
            if (part.type === "text") {
              return mine ? part.text : <Response key={index} part={part} />;
            }

            if (part.type === "reasoning") {
              return <Reasoning key={index} part={part} />;
            }

            if (isToolUIPart(part)) {
              if (isPlanToolPart(part)) return null;
              if (part.state !== "approval-requested") return <Tool key={index} part={part} />;

              return (
                <Tool
                  key={index}
                  part={part}
                  approvalUnavailable={approvalUnavailableOf(part)}
                  onApprove={({ id }) => onDecide?.(id, { decision: "approve" })}
                  onDeny={({ id, reason }) => {
                    const note = reason?.trim() ?? "";
                    return onDecide?.(
                      id,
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
