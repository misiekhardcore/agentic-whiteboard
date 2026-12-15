import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { OpenAIEmbeddings } from "@langchain/openai";
import { type Environment, envValue } from "@v2/config/env/read";

import { providerCredentials } from "../agent/providers";

export const EMBEDDING_DIMENSIONS = 768;

export type HelpEmbeddings = {
  model: string;
  document: EmbeddingsInterface;
  query: EmbeddingsInterface;
};

type EmbeddingParameters = NonNullable<
  ConstructorParameters<typeof GoogleGenerativeAIEmbeddings>[0]
>;

type EmbeddingTaskType = NonNullable<EmbeddingParameters["taskType"]>;

function taskType(value: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"): EmbeddingTaskType {
  return value as unknown as EmbeddingTaskType;
}

export function helpEmbeddingsFromEnvironment(
  env: Environment = process.env,
): HelpEmbeddings | null {
  const provider = envValue(env, "RAG_AI_PROVIDER");
  const model = envValue(env, "RAG_AI_MODEL");
  if (provider === undefined && model === undefined) return null;
  if (provider === undefined) {
    throw new Error("RAG_AI_PROVIDER is required when RAG_AI_MODEL is set.");
  }
  if (model === undefined) {
    throw new Error("RAG_AI_MODEL is required when RAG_AI_PROVIDER is set.");
  }

  if (provider === "gemini") {
    const credentials = providerCredentials(env, provider, "RAG_AI_PROVIDER");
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
        taskType: taskType("RETRIEVAL_DOCUMENT"),
      }),
      query: new GoogleGenerativeAIEmbeddings({
        ...shared,
        taskType: taskType("RETRIEVAL_QUERY"),
      }),
    };
  }

  if (provider === "openai") {
    const credentials = providerCredentials(env, provider, "RAG_AI_PROVIDER");
    const embeddings = new OpenAIEmbeddings({
      apiKey: credentials.apiKey,
      model,
      dimensions: EMBEDDING_DIMENSIONS,
      configuration: { baseURL: credentials.baseUrl },
    });

    return { model, document: embeddings, query: embeddings };
  }

  throw new Error(`RAG_AI_PROVIDER must be one of gemini, openai; received "${provider}".`);
}
