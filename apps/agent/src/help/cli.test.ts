import { describe, expect, it } from "vitest";

import { fakeHelpEmbeddings, helpPage, memoryHelpStore } from "../test-support/memory-help-store";

import { formatSearchResults, parseHelpCommand, runHelpCommand } from "./cli";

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
    const store = memoryHelpStore();
    const embeddings = fakeHelpEmbeddings();
    const lines: string[] = [];

    await runHelpCommand({
      command: { action: "index" },
      pages: [helpPage("one", { First: "A first sentence about workspaces." })],
      store,
      embeddings,
      stdout: (line) => lines.push(line),
    });

    expect(store.chunks.size).toBe(1);
    expect(store.records.size).toBe(1);
    expect(lines.join("\n")).toMatch(/added 1/i);
  });

  it("resets both tables and indexes again", async () => {
    const store = memoryHelpStore();
    const embeddings = fakeHelpEmbeddings();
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
      pages: [helpPage("one", { First: "A first sentence about workspaces." })],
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
    const store = memoryHelpStore();
    const embeddings = fakeHelpEmbeddings();
    await runHelpCommand({
      command: { action: "index" },
      pages: [helpPage("credits", { "What is a credit": "A credit is a thousand tokens." })],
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
    expect(lines.join("\n")).toContain("1.000");
  });
});
