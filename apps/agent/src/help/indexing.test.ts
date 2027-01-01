import { describe, expect, it } from "vitest";

import { fakeHelpEmbeddings, helpPage, memoryHelpStore } from "../test-support/memory-help-store";

import { chunkHelpPages } from "./corpus";
import { indexHelpCorpus } from "./indexing";

async function setup() {
  const store = memoryHelpStore();
  const fake = fakeHelpEmbeddings();
  const pages = [
    helpPage("one", {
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
    expect(fake.calls).toHaveLength(chunks.length);
  });

  it("writes no new row and calls no model on a second run", async () => {
    const { store, fake, pages } = await setup();
    const before = store.chunks.size;
    const callsBefore = fake.calls.length;

    const second = await indexHelpCorpus({
      pages,
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(second.numAdded).toBe(0);
    expect(second.numSkipped).toBe(before);
    expect(store.chunks.size).toBe(before);
    expect(fake.calls.length).toBe(callsBefore);
  });

  it("re-embeds only the edited section with a new id and deletes its old row", async () => {
    const { store, fake } = await setup();
    const oldIds = new Set(store.chunks.keys());
    const callsBefore = fake.calls.length;

    const edited = [
      helpPage("one", {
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
    expect(fake.calls.length - callsBefore).toBe(1);
    expect(store.chunks.size).toBe(oldIds.size);
    const ids = new Set(store.chunks.keys());
    expect([...ids].filter((id) => !oldIds.has(id))).toHaveLength(1);
    expect([...oldIds].filter((id) => !ids.has(id))).toHaveLength(1);
  });

  it("deletes the row of a section removed from a page", async () => {
    const { store, fake } = await setup();
    const before = store.chunks.size;
    const callsBefore = fake.calls.length;

    const shorter = [
      helpPage("one", {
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
    expect(fake.calls.length).toBe(callsBefore);
    expect([...store.chunks.values()].some((row) => row.anchor === "first-section")).toBe(false);
  });

  it("deletes every row of a removed page", async () => {
    const { store, fake } = await setup();
    const callsBefore = fake.calls.length;

    const result = await indexHelpCorpus({
      pages: [],
      store,
      embeddings: fake.embeddings,
      embeddingModel: "gemini-embedding-001",
    });

    expect(result.numDeleted).toBeGreaterThan(0);
    expect(store.chunks.size).toBe(0);
    expect(store.records.size).toBe(0);
    expect(fake.calls.length).toBe(callsBefore);
  });
});
