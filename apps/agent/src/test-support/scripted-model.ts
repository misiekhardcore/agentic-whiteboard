import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ToolDefinition } from "@langchain/core/language_models/base";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import type { ChatResult } from "@langchain/core/outputs";

export type ModelCall = {
  messages: BaseMessage[];
  signal: AbortSignal | undefined;
};

export type PlanStepInput = {
  title: string;
  status: "done" | "running" | "pending";
};

export function updatePlanReply(
  title: string,
  steps: readonly (string | PlanStepInput)[],
  options: { content?: string; reasoning?: string } = {},
): AIMessage {
  return new AIMessage({
    content: options.content ?? "",
    tool_calls: [
      {
        id: crypto.randomUUID(),
        name: "update_plan",
        args: {
          title,
          steps: steps.map((step) =>
            typeof step === "string" ? { title: step, status: "pending" } : step,
          ),
        },
      },
    ],
    additional_kwargs:
      options.reasoning === undefined ? {} : { reasoning_content: options.reasoning },
  });
}

export class ScriptedChatModel extends BaseChatModel {
  readonly calls: ModelCall[] = [];
  boundTools: ToolDefinition[][] = [];
  private readonly replies: AIMessage[];

  constructor(replies: AIMessage[]) {
    super({});
    this.replies = [...replies];
  }

  _llmType(): string {
    return "scripted";
  }

  override bindTools(tools: ToolDefinition[]) {
    this.boundTools.push(tools);
    return this;
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const result = await this._generate(messages, options);

    for (const generation of result.generations) {
      const message = generation.message;
      const chunk = AIMessageChunk.isInstance(message)
        ? message
        : new AIMessageChunk({
            content: message.content,
            tool_calls:
              "tool_calls" in message
                ? (message as { tool_calls?: AIMessage["tool_calls"] }).tool_calls
                : undefined,
            additional_kwargs: message.additional_kwargs,
            response_metadata: message.response_metadata,
            usage_metadata:
              "usage_metadata" in message
                ? (message as { usage_metadata?: AIMessage["usage_metadata"] }).usage_metadata
                : undefined,
            id: message.id,
            name: message.name,
          });
      const chatChunk = new ChatGenerationChunk({ message: chunk, text: generation.text });

      yield chatChunk;
      await runManager?.handleLLMNewToken(
        generation.text,
        undefined,
        undefined,
        undefined,
        undefined,
        { chunk: chatChunk },
      );
    }
  }

  _generate(messages: BaseMessage[], options?: { signal?: AbortSignal }): Promise<ChatResult> {
    this.calls.push({ messages, signal: options?.signal });

    if (options?.signal?.aborted === true) {
      return Promise.reject(new DOMException("The model call was cancelled.", "AbortError"));
    }

    const message = this.replies.shift();
    if (message === undefined) {
      return Promise.reject(new Error("the model was called more often than scripted"));
    }

    const chunk = new AIMessageChunk({
      content: message.content,
      tool_calls: message.tool_calls,
      invalid_tool_calls: message.invalid_tool_calls,
      additional_kwargs: message.additional_kwargs,
      response_metadata: message.response_metadata,
      usage_metadata: message.usage_metadata,
      id: message.id,
      name: message.name,
    });

    return Promise.resolve({
      generations: [
        { text: typeof message.content === "string" ? message.content : "", message: chunk },
      ],
    });
  }
}
