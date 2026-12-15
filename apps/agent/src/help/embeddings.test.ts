import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { OpenAIEmbeddings } from "@langchain/openai";
import { describe, expect, it } from "vitest";

import { EMBEDDING_DIMENSIONS, helpEmbeddingsFromEnvironment } from "./embeddings";

const gemini = {
  RAG_AI_PROVIDER: "gemini",
  RAG_AI_MODEL: "gemini-embedding-001",
  GEMINI_API_KEY: "test-key",
  GEMINI_BASE_URL: "https://generativelanguage.googleapis.com",
};

describe("the help embedding configuration", () => {
  it("builds Gemini document and query embeddings from the selected model", () => {
    const embeddings = helpEmbeddingsFromEnvironment(gemini);

    expect(embeddings?.model).toBe("gemini-embedding-001");
    expect(EMBEDDING_DIMENSIONS).toBe(768);

    const document = embeddings?.document as GoogleGenerativeAIEmbeddings;
    const query = embeddings?.query as GoogleGenerativeAIEmbeddings;
    expect(document).toBeInstanceOf(GoogleGenerativeAIEmbeddings);
    expect(query).toBeInstanceOf(GoogleGenerativeAIEmbeddings);
    expect(document.model).toBe("gemini-embedding-001");
    expect(document.outputDimensionality).toBe(768);
    expect(document.taskType).toBe("RETRIEVAL_DOCUMENT");
    expect(query.taskType).toBe("RETRIEVAL_QUERY");
  });

  it("builds OpenAI embeddings at 768 dimensions when openai is selected", () => {
    const embeddings = helpEmbeddingsFromEnvironment({
      RAG_AI_PROVIDER: "openai",
      RAG_AI_MODEL: "text-embedding-3-small",
      OPENAI_API_KEY: "test-key",
      OPENAI_BASE_URL: "https://api.openai.com/v1",
    });

    const document = embeddings?.document as OpenAIEmbeddings;
    expect(document).toBeInstanceOf(OpenAIEmbeddings);
    expect(embeddings?.model).toBe("text-embedding-3-small");
    expect(document.model).toBe("text-embedding-3-small");
    expect(document.dimensions).toBe(768);
    expect(embeddings?.query).toBe(document);
  });

  it("uses the OpenAI-compatible endpoint of another provider such as openrouter", () => {
    const embeddings = helpEmbeddingsFromEnvironment({
      RAG_AI_PROVIDER: "openrouter",
      RAG_AI_MODEL: "google/gemini-embedding-001",
      OPENROUTER_API_KEY: "test-key",
      OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
    });

    const document = embeddings?.document as OpenAIEmbeddings;
    expect(document).toBeInstanceOf(OpenAIEmbeddings);
    expect(embeddings?.model).toBe("google/gemini-embedding-001");
    expect(document.dimensions).toBe(768);
  });

  it("requires the provider, the model and the provider credentials", () => {
    expect(helpEmbeddingsFromEnvironment({})).toBeNull();
    expect(() => helpEmbeddingsFromEnvironment({ RAG_AI_PROVIDER: "gemini" })).toThrow(
      "RAG_AI_MODEL",
    );
    expect(() => helpEmbeddingsFromEnvironment({ RAG_AI_MODEL: "gemini-embedding-001" })).toThrow(
      "RAG_AI_PROVIDER",
    );
    expect(() =>
      helpEmbeddingsFromEnvironment({
        RAG_AI_PROVIDER: "gemini",
        RAG_AI_MODEL: "gemini-embedding-001",
      }),
    ).toThrow("GEMINI_API_KEY");
  });

  it("refuses a provider without an embeddings API", () => {
    expect(() =>
      helpEmbeddingsFromEnvironment({ RAG_AI_PROVIDER: "groq", RAG_AI_MODEL: "m" }),
    ).toThrow("RAG_AI_PROVIDER");
    expect(() =>
      helpEmbeddingsFromEnvironment({ RAG_AI_PROVIDER: "none", RAG_AI_MODEL: "m" }),
    ).toThrow("RAG_AI_PROVIDER");
  });
});
