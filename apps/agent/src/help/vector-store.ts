import { Document } from "@langchain/core/documents";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { VectorStore } from "@langchain/core/vectorstores";
import type { HelpPassageRecord, HelpSearchPort } from "@v2/capabilities";
import type { HelpStores } from "@v2/db";

export type HelpChunkStore = Pick<HelpStores, "addChunks" | "deleteChunks" | "searchChunks">;

export type HelpVectorStoreFields = {
  store: HelpChunkStore;
  embeddingModel: string;
  documentEmbeddings: EmbeddingsInterface;
  queryEmbeddings: EmbeddingsInterface;
};

function textMetadata(document: Document, key: string): string {
  const value: unknown = document.metadata[key];
  return typeof value === "string" ? value : "";
}

export class HelpVectorStore extends VectorStore {
  readonly store: HelpChunkStore;
  readonly embeddingModel: string;
  readonly documentEmbeddings: EmbeddingsInterface;

  constructor(fields: HelpVectorStoreFields) {
    super(fields.queryEmbeddings, {});
    this.store = fields.store;
    this.embeddingModel = fields.embeddingModel;
    this.documentEmbeddings = fields.documentEmbeddings;
  }

  _vectorstoreType(): string {
    return "help_chunk";
  }

  async addDocuments(
    documents: Document[],
    options?: Record<string, unknown>,
  ): Promise<string[] | void> {
    const vectors = await this.documentEmbeddings.embedDocuments(
      documents.map((document) => document.pageContent),
    );
    return this.addVectors(vectors, documents, options);
  }

  async addVectors(
    vectors: number[][],
    documents: Document[],
    options?: Record<string, unknown>,
  ): Promise<string[] | void> {
    if (vectors.length !== documents.length) {
      throw new Error("A help vector needs one document.");
    }

    const provided = Array.isArray(options?.ids) ? options.ids.map(String) : undefined;
    if (provided !== undefined && provided.length !== documents.length) {
      throw new Error("A help chunk needs one id per document.");
    }
    const ids = provided ?? documents.map(() => crypto.randomUUID());

    const rows = documents.map((document, index) => {
      const url = textMetadata(document, "url");
      if (url.length === 0) {
        throw new Error("A help chunk needs a source url.");
      }
      return {
        id: ids[index] as string,
        content: document.pageContent,
        embedding: vectors[index] as number[],
        embeddingModel: this.embeddingModel,
        title: textMetadata(document, "title"),
        heading: textMetadata(document, "heading"),
        anchor: textMetadata(document, "anchor"),
        url,
      };
    });

    await this.store.addChunks(rows);
    return ids;
  }

  override async delete(params?: Record<string, unknown>): Promise<void> {
    const ids = Array.isArray(params?.ids) ? params.ids.map(String) : [];
    await this.store.deleteChunks(ids);
  }

  async similaritySearchVectorWithScore(
    query: number[],
    k: number,
    filter?: this["FilterType"],
  ): Promise<[Document, number][]> {
    const floor =
      typeof filter === "object" && filter !== null && "floor" in filter
        ? Number((filter as { floor?: unknown }).floor)
        : 0;
    const rows = await this.store.searchChunks({
      embedding: query,
      limit: k,
      floor: Number.isFinite(floor) ? floor : 0,
    });

    return rows.map((row) => [
      new Document({
        pageContent: row.content,
        metadata: {
          id: row.id,
          title: row.title,
          heading: row.heading,
          anchor: row.anchor,
          url: row.url,
          embeddingModel: row.embeddingModel,
        },
      }),
      row.score,
    ]);
  }
}

export function createHelpSearcher(fields: HelpVectorStoreFields): HelpSearchPort {
  const vectorStore = new HelpVectorStore(fields);

  return {
    search: async ({ query, limit, floor }): Promise<HelpPassageRecord[]> => {
      const vector = await fields.queryEmbeddings.embedQuery(query);
      const matches = await vectorStore.similaritySearchVectorWithScore(vector, limit, { floor });

      return matches.map(([document, score]) => ({
        id: textMetadata(document, "id"),
        title: textMetadata(document, "title"),
        content: document.pageContent,
        url: textMetadata(document, "url"),
        score,
      }));
    },
  };
}
