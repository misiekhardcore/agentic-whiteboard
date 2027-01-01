import { Document } from "@langchain/core/documents";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { VectorStore } from "@langchain/core/vectorstores";
import type { HelpPassageRecord, HelpSearchPort } from "@v2/capabilities";
import type { HelpStores } from "@v2/db";

export type HelpChunkStore = Pick<HelpStores, "addChunks" | "deleteChunks">;

export type HelpVectorStoreFields = {
  store: HelpChunkStore;
  embeddingModel: string;
  documentEmbeddings: EmbeddingsInterface;
};

export type HelpSearcherFields = {
  store: Pick<HelpStores, "searchChunks">;
  queryEmbeddings: EmbeddingsInterface;
};

function textMetadata(document: Document, key: string): string {
  const value: unknown = document.metadata[key];
  return typeof value === "string" ? value : "";
}

export class HelpVectorStore extends VectorStore {
  readonly store: HelpChunkStore;
  readonly embeddingModel: string;

  constructor(fields: HelpVectorStoreFields) {
    super(fields.documentEmbeddings, {});
    this.store = fields.store;
    this.embeddingModel = fields.embeddingModel;
  }

  _vectorstoreType(): string {
    return "help_chunk";
  }

  async addDocuments(
    documents: Document[],
    options?: Record<string, unknown>,
  ): Promise<string[] | void> {
    const vectors = await this.embeddings.embedDocuments(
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

      const id = ids[index];
      const embedding = vectors[index];
      if (id === undefined || embedding === undefined) {
        throw new Error("A help chunk needs one id and one vector per document.");
      }

      return {
        id,
        content: document.pageContent,
        embedding,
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

  similaritySearchVectorWithScore(): Promise<[Document, number][]> {
    return Promise.reject(
      new Error("The help vector store indexes chunks; use createHelpSearcher to search."),
    );
  }
}

export function createHelpSearcher({ store, queryEmbeddings }: HelpSearcherFields): HelpSearchPort {
  return {
    search: async ({ query, limit, floor }): Promise<HelpPassageRecord[]> => {
      const embedding = await queryEmbeddings.embedQuery(query);
      const rows = await store.searchChunks({ embedding, limit, floor });
      return rows.map(({ id, title, content, url, score }) => ({ id, title, content, url, score }));
    },
  };
}
