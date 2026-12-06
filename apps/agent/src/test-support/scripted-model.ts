import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";

import type { AgentTool } from "../agent/tools";

export type ModelCall = {
  messages: BaseMessage[];
  signal: AbortSignal | undefined;
};

/**
 * A chat model that answers with the scripted messages in order and records
 * what the graph showed it. It never talks to a provider, so the graph's
 * behaviour is tested through its own seam.
 */
export class ScriptedChatModel extends BaseChatModel {
  readonly calls: ModelCall[] = [];
  /** The tools as the graph bound them, for the tool-binding tests. */
  boundTools: AgentTool[][] = [];
  toolsBound: string[][] = [];
  private readonly replies: AIMessage[];

  constructor(replies: AIMessage[]) {
    super({});
    this.replies = [...replies];
  }

  _llmType(): string {
    return "scripted";
  }

  override bindTools(tools: AgentTool[]) {
    this.boundTools.push(tools);
    this.toolsBound.push(tools.map((tool) => tool.name));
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
