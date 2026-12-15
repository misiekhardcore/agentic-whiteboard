import type { HelpChunkInput, HelpStores } from "@v2/db";
import { describe, expect, it } from "vitest";

import { formatSearchResults, parseHelpCommand, runHelpCommand } from "./cli";

function page(slug: string, heading: string, content: string) {
  return {
    slug,
    title: `Page ${slug}`,
    summary: "A page.",
    tags: ["test"],
    body: `## ${heading}\n\n${content}`,
  };
}

function fakeEmbeddings() {
  const calls: string[] = [];
  return {
    calls,
    model: "gemini-embedding-001",
    document: {
      embedDocuments: (texts: string[]) => {
        calls.push(...texts);
        return Promise.resolve(texts.map(() => [1, 0]));
      },
      embedQuery: (text: string) => {
        calls.push(text);
        return Promise.resolve([1, 0]);
      },
    },
    query: {
      embedDocuments: (texts: string[]) => Promise.resolve(texts.map(() => [1, 0])),
      embedQuery: (text: string) => {
        calls.push(text);
        return Promise.resolve([1, 0]);
      },
    },
  };
}

function memoryStore(): HelpStores & {
  records: Map<string, { groupId: string | null; updatedAt: number }>;
  chunks: Map<string, HelpChunkInput>;
} {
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
          .map(([key]) => key)
          .slice(0, options.limit ?? Number.POSITIVE_INFINITY),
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
    searchChunks: (input) =>
      Promise.resolve(
        [...chunks.values()].map((row) => ({
          ...row,
          score: 0.87,
        })),
      ).then((rows) => rows.slice(0, input.limit).filter((row) => row.score >= input.floor)),
    truncate: () => {
      chunks.clear();
      records.clear();
      return Promise.resolve();
    },
  };
}

describe("the help command line", () => {
  it("parses index, reset and search commands", () => {
    expect(parseHelpCommand(["index"])).toEqual({ action: "index" });
    expect(parseHelpCommand(["reset"])).toEqual({ action: "reset" });
    expect(parseHelpCommand(["search", "How do credits work?"])).toEqual({
      action: "search",
      query: "How do credits work?",
    });
    expect(() => parseHelpCommand(["search"])).toThrow();
    expect(() => parseHelpCommand(["unknown"])).toThrow();
  });

  it("formats the top pages with their scores and urls", () => {
    const output = formatSearchResults([
      { title: "Credits", url: "/help/credits#what-a-credit-is", score: 0.87 },
      { title: "Plans", url: "/help/plans-and-billing#free-and-pro", score: 0.61 },
    ]);

    expect(output).toContain("0.870");
    expect(output).toContain("Credits");
    expect(output).toContain("/help/credits#what-a-credit-is");
    expect(output).toContain("Plans");
    expect(formatSearchResults([])).toMatch(/no .*matched|no help/i);
  });

  it("indexes the pages into the store", async () => {
    const store = memoryStore();
    const embeddings = fakeEmbeddings();
    const lines: string[] = [];

    await runHelpCommand({
      command: { action: "index" },
      pages: [page("one", "First", "A first sentence about workspaces.")],
      store,
      embeddings,
      stdout: (line) => lines.push(line),
    });

    expect(store.chunks.size).toBe(1);
    expect(store.records.size).toBe(1);
    expect(lines.join("\n")).toMatch(/added 1/i);
  });

  it("resets both tables and indexes again", async () => {
    const store = memoryStore();
    const embeddings = fakeEmbeddings();
    store.records.set("stale", { groupId: null, updatedAt: 1 });
    store.chunks.set("stale-chunk", {
      id: "stale-chunk",
      content: "old",
      embedding: [1, 0],
      embeddingModel: "old",
      title: "Old",
      heading: "Old",
      anchor: "old",
      url: "/help/old#old",
    });

    await runHelpCommand({
      command: { action: "reset" },
      pages: [page("one", "First", "A first sentence about workspaces.")],
      store,
      embeddings,
      stdout: () => undefined,
    });

    expect(store.chunks.has("stale-chunk")).toBe(false);
    expect(store.records.has("stale")).toBe(false);
    expect(store.chunks.size).toBe(1);
    expect(store.records.size).toBe(1);
  });

  it("searches the index and prints the matches", async () => {
    const store = memoryStore();
    const embeddings = fakeEmbeddings();
    await runHelpCommand({
      command: { action: "index" },
      pages: [page("credits", "What is a credit", "A credit is a thousand tokens.")],
      store,
      embeddings,
      stdout: () => undefined,
    });
    const lines: string[] = [];

    await runHelpCommand({
      command: { action: "search", query: "What is a credit?" },
      pages: [],
      store,
      embeddings,
      stdout: (line) => lines.push(line),
    });

    expect(embeddings.calls).toContain("What is a credit?");
    expect(lines.join("\n")).toContain("Page credits");
    expect(lines.join("\n")).toContain("0.870");
  });
});
