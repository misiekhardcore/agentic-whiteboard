import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { type Environment, envValue, optional } from "@v2/config/env/read";

export type ModelEnvironment = Environment;

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  const openRouterKey = envValue(env, "OPENROUTER_API_KEY");
  const openRouterModel = envValue(env, "OPENROUTER_MODEL_NAME");

  if (openRouterKey !== undefined && openRouterModel !== undefined) {
    return new ChatOpenAI({
      apiKey: openRouterKey,
      model: openRouterModel,
      temperature: 0,
      configuration: { baseURL: OPENROUTER_BASE_URL },
    });
  }

  const groqKey = envValue(env, "GROQ_API_KEY");

  if (groqKey !== undefined) {
    return new ChatGroq({
      apiKey: groqKey,
      model: optional(env, "GROQ_MODEL_NAME", DEFAULT_GROQ_MODEL),
      temperature: 0,
    });
  }

  const apiKey = envValue(env, "AGENT_MODEL_API_KEY");
  const model = envValue(env, "AGENT_MODEL_NAME");
  if (apiKey === undefined || model === undefined) return null;

  const baseUrl = envValue(env, "AGENT_MODEL_BASE_URL");

  return new ChatOpenAI({
    apiKey,
    model,
    temperature: 0,
    configuration: baseUrl === undefined ? undefined : { baseURL: baseUrl },
  });
}
