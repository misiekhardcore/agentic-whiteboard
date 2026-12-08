import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";

export type ModelEnvironment = {
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL_NAME?: string;
  AGENT_MODEL_BASE_URL?: string;
  AGENT_MODEL_NAME?: string;
  AGENT_MODEL_API_KEY?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL_NAME?: string;
};

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function present(value: string | undefined): value is string {
  return value !== undefined && value.length > 0;
}

export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  if (present(env.OPENROUTER_API_KEY) && present(env.OPENROUTER_MODEL_NAME)) {
    return new ChatOpenAI({
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL_NAME,
      temperature: 0,
      configuration: { baseURL: OPENROUTER_BASE_URL },
    });
  }

  if (present(env.GROQ_API_KEY)) {
    return new ChatGroq({
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_MODEL_NAME ?? "llama-3.3-70b-versatile",
      temperature: 0,
    });
  }

  if (!present(env.AGENT_MODEL_API_KEY) || !present(env.AGENT_MODEL_NAME)) {
    return null;
  }

  return new ChatOpenAI({
    apiKey: env.AGENT_MODEL_API_KEY,
    model: env.AGENT_MODEL_NAME,
    temperature: 0,
    configuration: present(env.AGENT_MODEL_BASE_URL)
      ? { baseURL: env.AGENT_MODEL_BASE_URL }
      : undefined,
  });
}
