import { Document } from "@langchain/core/documents";
import { describe, expect, it } from "vitest";

import { fakeHelpEmbeddings, memoryHelpStore } from "../test-support/memory-help-store";

import { createHelpSearcher, HelpVectorStore } from "./vector-store";

const CHUNK_ID = "11111111-1111-4111-8111-111111111111";

describe("the help vector store", () => {
  it("adds vectors under the ids index() gives it", async () => {
    const store = memoryHelpStore();
    const vectorStore = new HelpVectorStore({
      store,
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: fakeHelpEmbeddings().embeddings,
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

    const ids = await vectorStore.addVectors([[0.1, 0.2]], docs, { ids: [CHUNK_ID] });

    expect(ids).toEqual([CHUNK_ID]);
    expect(store.chunks.get(CHUNK_ID)).toEqual(
      expect.objectContaining({
        id: CHUNK_ID,
        embedding: [0.1, 0.2],
        embeddingModel: "gemini-embedding-001",
        url: "/help/credits#what-a-credit-is",
        anchor: "what-a-credit-is",
      }),
    );
  });

  it("refuses a chunk without a source url", async () => {
    const vectorStore = new HelpVectorStore({
      store: memoryHelpStore(),
      embeddingModel: "gemini-embedding-001",
      documentEmbeddings: fakeHelpEmbeddings().embeddings,
    });

    await expect(
      vectorStore.addVectors(
        [[0.1, 0.2]],
        [new Document({ pageContent: "No url", metadata: { title: "Untitled" } })],
        { ids: [CHUNK_ID] },
      ),
    ).rejects.toThrow(/url/i);
  });

  it("answers a search with query embeddings and returns the matching rows", async () => {
    const store = memoryHelpStore();
    await store.addChunks([
      {
        id: CHUNK_ID,
        content: "Credits are a thousand tokens of agent work.",
        embedding: [1, 0],
        embeddingModel: "gemini-embedding-001",
        title: "Credits",
        heading: "What a credit is",
        anchor: "what-a-credit-is",
        url: "/help/credits#what-a-credit-is",
      },
    ]);
    const queries = fakeHelpEmbeddings();
    const searcher = createHelpSearcher({ store, queryEmbeddings: queries.embeddings });

    const rows = await searcher.search({ query: "What is a credit?", limit: 5, floor: 0.5 });

    expect(queries.calls).toEqual(["What is a credit?"]);
    expect(rows).toEqual([
      {
        id: CHUNK_ID,
        title: "Credits",
        content: "Credits are a thousand tokens of agent work.",
        url: "/help/credits#what-a-credit-is",
        score: 1,
      },
    ]);
  });
});
