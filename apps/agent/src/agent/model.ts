import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";

export type ModelEnvironment = {
  AGENT_MODEL_BASE_URL?: string;
  AGENT_MODEL_NAME?: string;
  AGENT_MODEL_API_KEY?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL_NAME?: string;
};

/**
 * The model is configuration, not code: an OpenAI-compatible endpoint named by
 * `AGENT_MODEL_*`, or Groq's own client when `GROQ_API_KEY` is set. Nothing
 * outside this service names a provider.
 */
export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  const groqKey = env.GROQ_API_KEY;
  if (groqKey !== undefined && groqKey.length > 0) {
    return new ChatGroq({
      apiKey: groqKey,
      model: env.GROQ_MODEL_NAME ?? "llama-3.3-70b-versatile",
      temperature: 0,
    });
  }

  const apiKey = env.AGENT_MODEL_API_KEY;
  const name = env.AGENT_MODEL_NAME;
  if (apiKey === undefined || apiKey.length === 0 || name === undefined || name.length === 0) {
    return null;
  }

  return new ChatOpenAI({
    apiKey,
    model: name,
    temperature: 0,
    configuration:
      env.AGENT_MODEL_BASE_URL === undefined || env.AGENT_MODEL_BASE_URL.length === 0
        ? undefined
        : { baseURL: env.AGENT_MODEL_BASE_URL },
  });
}
