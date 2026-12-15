import { describe, expect, it } from "vitest";

import { chunkHelpPages } from "./corpus";
import { indexHelpCorpus } from "./indexing";
import type { HelpIndexStore } from "./indexing";

type StoredChunk = Parameters<HelpIndexStore["addChunks"]>[0][number];

function page(slug: string, sections: Record<string, string>) {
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

function memoryStore(): HelpIndexStore & {
  records: Map<string, { groupId: string | null; updatedAt: number }>;
  chunks: Map<string, StoredChunk>;
} {
  const records = new Map<string, { groupId: string | null; updatedAt: number }>();
  const chunks = new Map<string, StoredChunk>();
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
    searchChunks: () => Promise.resolve([]),
  };
}

function embeddings() {
  const calls: string[][] = [];
  const fake = {
    embedDocuments: (texts: string[]) => {
      calls.push(texts);
      return Promise.resolve(texts.map((text) => [text.length, text.charCodeAt(0) % 17]));
    },
    embedQuery: (text: string) => {
      calls.push([text]);
      return Promise.resolve([text.length, text.charCodeAt(0) % 17]);
    },
  };

  return { calls, embeddings: fake };
}

async function setup() {
  const store = memoryStore();
  const fake = embeddings();
  const pages = [
    page("one", {
      "First section": "The first section explains workspaces and their stages in one sentence.",
      "Second section": "The second section explains credits and their monthly allowance.",
    }),
  ];
  const result = await indexHelpCorpus({
    pages,
    store,
    embeddings: fake.embeddings,
    embeddingModel: "gemini-embedding-001",
  });
  return { store, fake, pages, result };
}

describe("indexing the help corpus", () => {
  it("writes one chunk row per section with its citation and embedding model", async () => {
    const { store, pages, fake } = await setup();
    const chunks = await chunkHelpPages(pages);

    expect(store.chunks.size).toBe(chunks.length);
    expect(store.records.size).toBe(chunks.length);

    const rows = [...store.chunks.values()];
    for (const row of rows) {
      expect(row.url).toMatch(/^\/help\/one#[a-z0-9-]+$/);
      expect(row.anchor.length).toBeGreaterThan(0);
      expect(row.title).toBe("Page one");
      expect(row.embeddingModel).toBe("gemini-embedding-001");
    }
    expect(fake.calls.flat()).toHaveLength(chunks.length);
  });

  it("writes no new row and calls no model on a second run", async () => {
    const { store, fake, pages } = await setup();
    const before = store.chunks.size;
    const callsBefore = fake.calls.flat().length;

    const second = await indexHelpCorpus({
      pages,
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(second.numAdded).toBe(0);
    expect(second.numSkipped).toBe(before);
    expect(store.chunks.size).toBe(before);
    expect(fake.calls.flat().length).toBe(callsBefore);
  });

  it("re-embeds only the edited section with a new id and deletes its old row", async () => {
    const { store, fake } = await setup();
    const oldIds = new Set(store.chunks.keys());
    const callsBefore = fake.calls.flat().length;

    const edited = [
      page("one", {
        "First section": "The first section now mentions the board and its four stages clearly.",
        "Second section": "The second section explains credits and their monthly allowance.",
      }),
    ];

    const result = await indexHelpCorpus({
      pages: edited,
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(result.numAdded).toBe(1);
    expect(result.numDeleted).toBe(1);
    expect(fake.calls.flat().length - callsBefore).toBe(1);
    expect(store.chunks.size).toBe(oldIds.size);
    const ids = new Set(store.chunks.keys());
    expect([...ids].filter((id) => !oldIds.has(id))).toHaveLength(1);
    expect([...oldIds].filter((id) => !ids.has(id))).toHaveLength(1);
  });

  it("deletes the row of a section removed from a page", async () => {
    const { store, fake } = await setup();
    const before = store.chunks.size;
    const callsBefore = fake.calls.flat().length;

    const shorter = [
      page("one", {
        "Second section": "The second section explains credits and their monthly allowance.",
      }),
    ];

    const result = await indexHelpCorpus({
      pages: shorter,
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(result.numDeleted).toBe(before - 1);
    expect(store.chunks.size).toBe(before - 1);
    expect(fake.calls.flat().length).toBe(callsBefore);
    expect([...store.chunks.values()].some((row) => row.anchor === "first-section")).toBe(false);
  });

  it("deletes every row of a removed page", async () => {
    const { store, fake } = await setup();
    const callsBefore = fake.calls.flat().length;

    const result = await indexHelpCorpus({
      pages: [],
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(result.numDeleted).toBeGreaterThan(0);
    expect(store.chunks.size).toBe(0);
    expect(store.records.size).toBe(0);
    expect(fake.calls.flat().length).toBe(callsBefore);
  });
});
