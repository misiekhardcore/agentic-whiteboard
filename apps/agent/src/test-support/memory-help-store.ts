import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import type { HelpPage } from "@v2/capabilities";
import type { HelpChunkInput, HelpChunkMatch, HelpStores } from "@v2/db";

export type MemoryHelpStore = HelpStores & {
  records: Map<string, { groupId: string | null; updatedAt: number }>;
  chunks: Map<string, HelpChunkInput>;
};

function scoreOf(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }

  return leftNorm === 0 || rightNorm === 0 ? 0 : dot / Math.sqrt(leftNorm * rightNorm);
}

export function memoryHelpStore(): MemoryHelpStore {
  const records = new Map<string, { groupId: string | null; updatedAt: number }>();
  const chunks = new Map<string, HelpChunkInput>();
  let clock = 1000;

  return {
    records,
    chunks,
    now: () => Promise.resolve((clock += 1)),
    upsertRecords: (keys, options) => {
      const groupIds = options.groupIds ?? keys.map(() => null);
      const updatedAt = Math.max(clock, options.timeAtLeast ?? 0);
      for (const [index, key] of keys.entries()) {
        records.set(key, { groupId: groupIds[index] ?? null, updatedAt });
      }
      return Promise.resolve();
    },
    existingRecords: (keys) => Promise.resolve(keys.map((key) => records.has(key))),
    listRecordKeys: (options) =>
      Promise.resolve(
        [...records.entries()]
          .filter(([, row]) => options.before === undefined || row.updatedAt < options.before)
          .filter(([, row]) => options.after === undefined || row.updatedAt > options.after)
          .filter(
            ([, row]) => options.groupIds === undefined || options.groupIds.includes(row.groupId),
          )
          .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
          .slice(0, options.limit ?? Number.POSITIVE_INFINITY)
          .map(([key]) => key),
      ),
    deleteRecords: (keys) => {
      for (const key of keys) records.delete(key);
      return Promise.resolve();
    },
    addChunks: (rows) => {
      for (const row of rows) chunks.set(row.id, row);
      return Promise.resolve();
    },
    deleteChunks: (ids) => {
      for (const id of ids) chunks.delete(id);
      return Promise.resolve();
    },
    searchChunks: ({ embedding, limit, floor }) =>
      Promise.resolve(
        [...chunks.values()]
          .map((row): HelpChunkMatch => ({ ...row, score: scoreOf(row.embedding, embedding) }))
          .filter((row) => row.score >= floor)
          .sort((left, right) => right.score - left.score)
          .slice(0, limit),
      ),
    truncate: () => {
      chunks.clear();
      records.clear();
      return Promise.resolve();
    },
  };
}

export function fakeHelpEmbeddings() {
  const calls: string[] = [];
  const embeddings: EmbeddingsInterface = {
    embedDocuments: (texts) => {
      calls.push(...texts);
      return Promise.resolve(texts.map(() => [1, 0]));
    },
    embedQuery: (text) => {
      calls.push(text);
      return Promise.resolve([1, 0]);
    },
  };

  return {
    calls,
    embeddings,
    model: "gemini-embedding-001",
    document: embeddings,
    query: embeddings,
  };
}

export function helpPage(slug: string, sections: Record<string, string>): HelpPage {
  return {
    slug,
    title: `Page ${slug}`,
    summary: "A page.",
    tags: ["test"],
    body: Object.entries(sections)
      .map(([heading, content]) => `## ${heading}\n\n${content}`)
      .join("\n\n"),
  };
}
