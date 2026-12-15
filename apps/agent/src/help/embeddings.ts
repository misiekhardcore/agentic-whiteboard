import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { optional, envValue } from "@v2/config/env/read";
import type { Environment } from "@v2/config/env/read";

export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";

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
  const apiKey = envValue(env, "GEMINI_API_KEY");
  if (apiKey === undefined) return null;

  const model = optional(env, "EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL);
  const shared = { apiKey, model, outputDimensionality: EMBEDDING_DIMENSIONS };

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
