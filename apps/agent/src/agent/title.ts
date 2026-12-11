import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";
import { CHAT_TITLE_MAX } from "@v2/contracts";

export const TITLE_SOURCE_MAX_LENGTH = 2_000;

const TITLE_TIMEOUT_MS = 15_000;

const TITLE_PROMPT = [
  "Name the conversation in one short line.",
  "Say what it is about, in the language of the messages.",
  "Use no quotes and no closing full stop, and at most 120 characters.",
].join(" ");

export type TitleModelEnvironment = {
  TITLE_AI_BASE_URL?: string;
  TITLE_AI_API_KEY?: string;
  TITLE_AI_MODEL?: string;
  TITLE_AI_REASONING_EFFORT?: string;
};

function present(value: string | undefined): value is string {
  return value !== undefined && value.length > 0;
}

export function titleModelFromEnvironment(
  env: TitleModelEnvironment = process.env,
): BaseChatModel | null {
  if (
    !present(env.TITLE_AI_BASE_URL) ||
    !present(env.TITLE_AI_API_KEY) ||
    !present(env.TITLE_AI_MODEL)
  ) {
    return null;
  }

  return new ChatOpenAI({
    apiKey: env.TITLE_AI_API_KEY,
    model: env.TITLE_AI_MODEL,
    temperature: 0,
    maxRetries: 0,
    configuration: { baseURL: env.TITLE_AI_BASE_URL },
    ...(present(env.TITLE_AI_REASONING_EFFORT)
      ? { modelKwargs: { reasoning_effort: env.TITLE_AI_REASONING_EFFORT } }
      : {}),
  });
}

function textOf(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content;

  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

export function isFirstTurn(messages: readonly BaseMessage[]): boolean {
  const prompts = messages.filter((message) => HumanMessage.isInstance(message));
  if (prompts.length !== 1) return false;

  return messages.some(
    (message) => AIMessage.isInstance(message) && textOf(message).trim().length > 0,
  );
}

export function titleSource(messages: readonly BaseMessage[]): string {
  const promptAt = messages.findIndex((message) => HumanMessage.isInstance(message));
  if (promptAt === -1) return "";

  const reply = messages
    .slice(promptAt + 1)
    .find((message) => AIMessage.isInstance(message) && textOf(message).trim().length > 0);

  const source = [messages[promptAt], reply]
    .filter((message): message is BaseMessage => message !== undefined)
    .map((message) => textOf(message).trim())
    .join("\n\n");

  return source.slice(0, TITLE_SOURCE_MAX_LENGTH);
}

const SURROUNDING_QUOTES = /^["'“”‘’`]+|["'“”‘’`]+$/g;

export function cleanTitle(reply: string): string {
  const line = reply.split("\n").find((one) => one.trim().length > 0) ?? "";

  return line
    .replace(/\s+/g, " ")
    .trim()
    .replace(SURROUNDING_QUOTES, "")
    .trim()
    .replace(/\.$/, "")
    .trim()
    .slice(0, CHAT_TITLE_MAX)
    .trim();
}

export type TitleSubject = {
  findById(id: string): Promise<{ titleGenerated: boolean } | null>;
  nameGeneratedThread(id: string, input: { title: string }): Promise<boolean>;
};

export async function nameThread(input: {
  threadId: string;
  messages: readonly BaseMessage[];
  model: BaseChatModel | null;
  threads: TitleSubject;
}): Promise<boolean> {
  const { threadId, messages, model, threads } = input;
  if (model === null) return false;

  try {
    const thread = await threads.findById(threadId);
    if (thread === null || thread.titleGenerated) return false;

    const source = titleSource(messages);
    if (source.length === 0) return false;

    const reply = await model.invoke([new SystemMessage(TITLE_PROMPT), new HumanMessage(source)], {
      signal: AbortSignal.timeout(TITLE_TIMEOUT_MS),
    });

    const title = cleanTitle(textOf(reply));
    if (title.length === 0) throw new Error("The title endpoint answered nothing usable.");

    return await threads.nameGeneratedThread(threadId, { title });
  } catch (error) {
    console.error("[ai] titles", error);
    return false;
  }
}
