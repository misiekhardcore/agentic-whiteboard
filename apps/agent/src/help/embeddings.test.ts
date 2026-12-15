import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  helpEmbeddingsFromEnvironment,
} from "./embeddings";

describe("the help embedding configuration", () => {
  it("uses gemini-embedding-001 at 768 dimensions with separate task types", () => {
    const embeddings = helpEmbeddingsFromEnvironment({ GEMINI_API_KEY: "test-key" });

    expect(embeddings).not.toBeNull();
    expect(embeddings?.model).toBe(DEFAULT_EMBEDDING_MODEL);
    expect(DEFAULT_EMBEDDING_MODEL).toBe("gemini-embedding-001");
    expect(EMBEDDING_DIMENSIONS).toBe(768);

    const document = embeddings?.document as GoogleGenerativeAIEmbeddings;
    const query = embeddings?.query as GoogleGenerativeAIEmbeddings;
    expect(document).toBeInstanceOf(GoogleGenerativeAIEmbeddings);
    expect(query).toBeInstanceOf(GoogleGenerativeAIEmbeddings);
    expect(document.model).toBe("gemini-embedding-001");
    expect(document.outputDimensionality).toBe(768);
    expect(document.taskType).toBe("RETRIEVAL_DOCUMENT");
    expect(query.outputDimensionality).toBe(768);
    expect(query.taskType).toBe("RETRIEVAL_QUERY");
  });

  it("lets EMBEDDING_MODEL override the model name", () => {
    const embeddings = helpEmbeddingsFromEnvironment({
      GEMINI_API_KEY: "test-key",
      EMBEDDING_MODEL: "gemini-embedding-custom",
    });

    expect(embeddings?.model).toBe("gemini-embedding-custom");
    expect((embeddings?.document as GoogleGenerativeAIEmbeddings).model).toBe(
      "gemini-embedding-custom",
    );
  });

  it("needs GEMINI_API_KEY", () => {
    expect(helpEmbeddingsFromEnvironment({})).toBeNull();
    expect(helpEmbeddingsFromEnvironment({ GEMINI_API_KEY: "   " })).toBeNull();
  });
});
