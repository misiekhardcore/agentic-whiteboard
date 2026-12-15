import { Document } from "@langchain/core/documents";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { index } from "@langchain/core/indexing";
import type { HelpPage } from "@v2/capabilities";
import type { HelpStores } from "@v2/db";

import { chunkHelpPages } from "./corpus";
import { createHelpRecordManager } from "./record-manager";
import { HelpVectorStore } from "./vector-store";

export type HelpIndexStore = Pick<
  HelpStores,
  | "now"
  | "upsertRecords"
  | "existingRecords"
  | "listRecordKeys"
  | "deleteRecords"
  | "addChunks"
  | "deleteChunks"
  | "searchChunks"
>;

export type HelpIndexResult = Awaited<ReturnType<typeof index>>;

export async function indexHelpCorpus(input: {
  pages: readonly HelpPage[];
  store: HelpIndexStore;
  embeddings: EmbeddingsInterface;
  embeddingModel: string;
}): Promise<HelpIndexResult> {
  const chunks = await chunkHelpPages(input.pages);
  const documents = chunks.map(
    (chunk) =>
      new Document({
        pageContent: chunk.content,
        metadata: {
          title: chunk.title,
          heading: chunk.heading,
          anchor: chunk.anchor,
          url: chunk.url,
        },
      }),
  );

  const recordManager = createHelpRecordManager(input.store);
  const vectorStore = new HelpVectorStore({
    store: input.store,
    embeddingModel: input.embeddingModel,
    documentEmbeddings: input.embeddings,
    queryEmbeddings: input.embeddings,
  });

  return index({
    docsSource: documents,
    recordManager,
    vectorStore,
    options: { cleanup: "full", batchSize: 100 },
  });
}
