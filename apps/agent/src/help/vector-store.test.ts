import { Document } from "@langchain/core/documents";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import type { HelpChunkInput } from "@v2/db";
import { describe, expect, it } from "vitest";

import { createHelpSearcher, HelpVectorStore } from "./vector-store";

function embeddings(dimensions = 2): EmbeddingsInterface & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    embedDocuments: (texts) => {
      calls.push(...texts);
      return Promise.resolve(texts.map(() => Array.from({ length: dimensions }, () => 1)));
    },
    embedQuery: (text) => {
      calls.push(text);
      return Promise.resolve(Array.from({ length: dimensions }, () => 1));
    },
  };
}

function chunkStore() {
  const rows: HelpChunkInput[] = [];
  return {
    rows,
    addChunks: (added: typeof rows) => {
      rows.push(...added);
      return Promise.resolve();
    },
    deleteChunks: () => Promise.resolve(),
    searchChunks: (input: { embedding: number[]; limit: number; floor: number }) => {
      void input;
      return Promise.resolve([
        {
          id: "11111111-1111-4111-8111-111111111111",
          content: "Credits are a thousand tokens of agent work.",
          embeddingModel: "gemini-embedding-001",
          title: "Credits",
          heading: "What a credit is",
          anchor: "what-a-credit-is",
          url: "/help/credits#what-a-credit-is",
          score: 0.87,
        },
      ]);
    },
  };
}

describe("the help vector store", () => {
  it("adds vectors under the ids index() gives it", async () => {
    const store = chunkStore();
    const vectorStore = new HelpVectorStore({
      store,
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: embeddings(),
      queryEmbeddings: embeddings(),
    });
    const docs = [
      new Document({
        pageContent: "Credits are a thousand tokens.",
        metadata: {
          title: "Credits",
          heading: "What a credit is",
          anchor: "what-a-credit-is",
          url: "/help/credits#what-a-credit-is",
        },
      }),
    ];

    const ids = await vectorStore.addVectors([[0.1, 0.2]], docs, {
      ids: ["11111111-1111-4111-8111-111111111111"],
    });

    expect(ids).toEqual(["11111111-1111-4111-8111-111111111111"]);
    expect(store.rows).toEqual([
      expect.objectContaining({
        id: "11111111-1111-4111-8111-111111111111",
        embedding: [0.1, 0.2],
        embeddingModel: "gemini-embedding-001",
        url: "/help/credits#what-a-credit-is",
        anchor: "what-a-credit-is",
      }),
    ]);
  });

  it("refuses a chunk without a source url", async () => {
    const vectorStore = new HelpVectorStore({
      store: chunkStore(),
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: embeddings(),
      queryEmbeddings: embeddings(),
    });

    await expect(
      vectorStore.addVectors(
        [[0.1, 0.2]],
        [new Document({ pageContent: "No url", metadata: { title: "Untitled" } })],
        { ids: ["11111111-1111-4111-8111-111111111111"] },
      ),
    ).rejects.toThrow(/url/i);
  });

  it("answers a search with the floor and the limit it was given", async () => {
    const store = chunkStore();
    const queries = embeddings();
    const vectorStore = new HelpVectorStore({
      store,
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: embeddings(),
      queryEmbeddings: queries,
    });

    const searcher = createHelpSearcher({
      store,
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: embeddings(),
      queryEmbeddings: queries,
    });

    const rows = await searcher.search({ query: "What is a credit?", limit: 5, floor: 0.5 });

    expect(queries.calls).toEqual(["What is a credit?"]);
    expect(rows).toEqual([
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Credits",
        content: "Credits are a thousand tokens of agent work.",
        url: "/help/credits#what-a-credit-is",
        score: 0.87,
      },
    ]);
    expect(vectorStore).toBeInstanceOf(HelpVectorStore);
  });
});
