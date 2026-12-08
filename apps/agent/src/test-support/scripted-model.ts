import type { ToolDefinition } from "@langchain/core/language_models/base";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AIMessage, BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";

export type ModelCall = {
  messages: BaseMessage[];
  signal: AbortSignal | undefined;
};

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

  _generate(messages: BaseMessage[], options?: { signal?: AbortSignal }): Promise<ChatResult> {
    this.calls.push({ messages, signal: options?.signal });

    if (options?.signal?.aborted === true) {
      return Promise.reject(new DOMException("The model call was cancelled.", "AbortError"));
    }

    const message = this.replies.shift();
    if (message === undefined) {
      return Promise.reject(new Error("the model was called more often than scripted"));
    }

    return Promise.resolve({
      generations: [{ text: typeof message.content === "string" ? message.content : "", message }],
    });
  }
}
