import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { helpStores } from "./help-store";
import type { HelpDatabase, HelpStores } from "./help-store";

const clients: PGlite[] = [];
let store: HelpStores;

const DIMENSIONS = 768;
const RECORD_A = "00000000-0000-4000-8000-00000000000a";
const RECORD_B = "00000000-0000-4000-8000-00000000000b";
const CHUNK_A = "11111111-1111-4111-8111-111111111111";
const CHUNK_B = "22222222-2222-4222-8222-222222222222";
const CHUNK_C = "33333333-3333-4333-8333-333333333333";

function embeddingOf(...values: number[]): number[] {
  return [...values, ...Array.from({ length: DIMENSIONS - values.length }, () => 0)];
}

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  store = helpStores(database as unknown as HelpDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the help index record table", () => {
  it("updates keys with group ids and reports which keys exist", async () => {
    await store.upsertRecords([RECORD_A, RECORD_B], {
      groupIds: ["getting-started", null],
    });

    expect(await store.existingRecords([RECORD_B, RECORD_A, CHUNK_C])).toEqual([true, true, false]);
  });

  it("lists keys before a time and deletes the ones it names", async () => {
    const start = await store.now();
    await store.upsertRecords([RECORD_A], { timeAtLeast: start });
    await new Promise((resolve) => setTimeout(resolve, 15));
    const later = await store.now();
    await store.upsertRecords([RECORD_B], { timeAtLeast: later });

    expect(await store.listRecordKeys({ before: later })).toEqual([RECORD_A]);
    expect(await store.listRecordKeys({ after: start })).toEqual([RECORD_B]);
    expect(await store.listRecordKeys({ before: later, limit: 1 })).toEqual([RECORD_A]);

    await store.deleteRecords([RECORD_A]);
    expect(await store.existingRecords([RECORD_A, RECORD_B])).toEqual([false, true]);
  });

  it("keeps a key's group id for an incremental lookup", async () => {
    await store.upsertRecords([RECORD_A, RECORD_B], { groupIds: ["one", "two"] });

    expect(await store.listRecordKeys({ groupIds: ["one"] })).toEqual([RECORD_A]);
  });
});

describe("the help chunk table", () => {
  it("stores chunks with their citation fields and embedding model", async () => {
    await store.addChunks([
      {
        id: CHUNK_A,
        content: "A workspace has one stage.",
        embedding: embeddingOf(1, 0),
        embeddingModel: "gemini-embedding-001",
        title: "Workspaces and the board",
        heading: "Stages",
        anchor: "stages",
        url: "/help/workspaces-and-kanban#stages",
      },
    ]);

    const rows = await store.searchChunks({ embedding: embeddingOf(1, 0), limit: 5, floor: 0 });
    expect(rows).toEqual([
      expect.objectContaining({
        id: CHUNK_A,
        url: "/help/workspaces-and-kanban#stages",
        anchor: "stages",
        title: "Workspaces and the board",
        embeddingModel: "gemini-embedding-001",
        score: 1,
      }),
    ]);
  });

  it("returns the closest chunks above the floor, sorted and limited", async () => {
    const base = {
      embeddingModel: "gemini-embedding-001",
      title: "Help",
      heading: "Section",
      anchor: "section",
    };
    await store.addChunks([
      { ...base, id: CHUNK_A, content: "closest", embedding: embeddingOf(1, 0), url: "/help/a#a" },
      { ...base, id: CHUNK_B, content: "next", embedding: embeddingOf(0.9, 0.1), url: "/help/b#b" },
      { ...base, id: CHUNK_C, content: "far", embedding: embeddingOf(0, 1), url: "/help/c#c" },
    ]);

    const above = await store.searchChunks({ embedding: embeddingOf(1, 0), limit: 5, floor: 0.5 });
    expect(above.map((row) => row.id)).toEqual([CHUNK_A, CHUNK_B]);
    expect(above[0]!.score).toBeGreaterThan(above[1]!.score);

    const limited = await store.searchChunks({ embedding: embeddingOf(1, 0), limit: 1, floor: 0 });
    expect(limited.map((row) => row.id)).toEqual([CHUNK_A]);

    const none = await store.searchChunks({ embedding: embeddingOf(0, 1), limit: 5, floor: 0.99 });
    expect(none.map((row) => row.id)).toEqual([CHUNK_C]);
  });

  it("deletes one chunk, and truncating removes both tables", async () => {
    const base = {
      embedding: embeddingOf(1, 0),
      embeddingModel: "gemini-embedding-001",
      title: "Help",
      heading: "Section",
      anchor: "section",
      url: "/help/a#a",
    };
    await store.addChunks([
      { ...base, id: CHUNK_A, content: "one" },
      { ...base, id: CHUNK_B, content: "two" },
    ]);
    await store.upsertRecords([RECORD_A], {});

    await store.deleteChunks([CHUNK_A]);
    expect(
      (await store.searchChunks({ embedding: embeddingOf(1, 0), limit: 5, floor: 0 })).map(
        (r) => r.id,
      ),
    ).toEqual([CHUNK_B]);

    await store.truncate();
    expect(await store.searchChunks({ embedding: embeddingOf(1, 0), limit: 5, floor: 0 })).toEqual(
      [],
    );
    expect(await store.existingRecords([RECORD_A])).toEqual([false]);
  });
});
