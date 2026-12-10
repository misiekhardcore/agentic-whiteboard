"use client";

import { MessageActions } from "@konopskidev/ui/components/ai/message-actions";
import type { MessageActionsProps } from "@konopskidev/ui/components/ai/message-actions";
import { Reasoning } from "@konopskidev/ui/components/ai/reasoning";
import { Response } from "@konopskidev/ui/components/ai/response";
import { Tool } from "@konopskidev/ui/components/ai/tool";
import type { ToolPart } from "@konopskidev/ui/components/ai/tool";
import { Bubble, BubbleContent } from "@konopskidev/ui/components/bubble";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageGroup,
} from "@konopskidev/ui/components/message";
import type { UIMessage } from "ai";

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

export function ChatMessage({ message }: { message: UIMessage }) {
  const mine = message.role === "user";
  const actionText = actionTextOf(message);

  return (
    <Message align={mine ? "end" : "start"}>
      <MessageContent>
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

        {actionText.length === 0 ? null : (
          <MessageFooter>
            <MessageActions
              copyValue={actionText}
              onCopy={copyAction}
              onReadAloud={mine ? undefined : () => readAloud(actionText)}
            />
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}
