import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import type { GoogleGenerativeAIEmbeddingsParams } from "@langchain/google-genai";
import { OpenAIEmbeddings } from "@langchain/openai";
import { type Environment, envValue, requiredAll } from "@v2/config/env/read";
import { MODEL_PROVIDERS } from "@v2/contracts";
import type { ModelProvider } from "@v2/contracts";

import { providerCredentials } from "../agent/providers";

export const EMBEDDING_DIMENSIONS = 768;

export type HelpEmbeddings = {
  model: string;
  document: EmbeddingsInterface;
  query: EmbeddingsInterface;
};

type EmbeddingTaskType = NonNullable<GoogleGenerativeAIEmbeddingsParams["taskType"]>;

function taskType(value: EmbeddingTaskType): EmbeddingTaskType {
  return value;
}

function buildHelpEmbeddings(
  env: Environment,
  provider: ModelProvider,
  model: string,
): HelpEmbeddings {
  const credentials = providerCredentials(env, provider, "RAG_AI_PROVIDER");

  if (credentials.provider === "gemini") {
    const shared = {
      apiKey: credentials.apiKey,
      baseUrl: credentials.baseUrl,
      model,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    };

    return {
      model,
      document: new GoogleGenerativeAIEmbeddings({
        ...shared,
        taskType: taskType("RETRIEVAL_DOCUMENT" as EmbeddingTaskType),
      }),
      query: new GoogleGenerativeAIEmbeddings({
        ...shared,
        taskType: taskType("RETRIEVAL_QUERY" as EmbeddingTaskType),
      }),
    };
  }

  const embeddings = new OpenAIEmbeddings({
    apiKey: credentials.apiKey,
    model,
    dimensions: EMBEDDING_DIMENSIONS,
    configuration: { baseURL: credentials.baseUrl },
  });

  return { model, document: embeddings, query: embeddings };
}

export function helpEmbeddingsFromEnvironment(
  env: Environment,
  options: { required: true },
): HelpEmbeddings;
export function helpEmbeddingsFromEnvironment(env?: Environment): HelpEmbeddings | null;
export function helpEmbeddingsFromEnvironment(
  env: Environment = process.env,
  options: { required?: boolean } = {},
): HelpEmbeddings | null {
  const providerName = "RAG_AI_PROVIDER";
  const modelName = "RAG_AI_MODEL";
  if (
    options.required !== true &&
    envValue(env, providerName) === undefined &&
    envValue(env, modelName) === undefined
  ) {
    return null;
  }

  const selected = requiredAll(env, [providerName, modelName] as const, (missing) =>
    options.required === true
      ? `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} required: the help index embeds every chunk with them.`
      : `${missing.join(", ")} is required when the other RAG_AI_* variable is set.`,
  );

  const provider = MODEL_PROVIDERS.find((known) => known === selected.RAG_AI_PROVIDER);
  if (provider === undefined) {
    throw new Error(`${providerName} must be one of ${MODEL_PROVIDERS.join(", ")}.`);
  }

  return buildHelpEmbeddings(env, provider, selected.RAG_AI_MODEL);
}
