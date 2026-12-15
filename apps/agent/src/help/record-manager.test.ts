import type { HelpStores } from "@v2/db";
import { describe, expect, it } from "vitest";

import { createHelpRecordManager } from "./record-manager";

function store(overrides: Partial<HelpStores> = {}): HelpStores {
  return {
    now: () => Promise.resolve(100),
    upsertRecords: () => Promise.resolve(),
    existingRecords: () => Promise.resolve([]),
    listRecordKeys: () => Promise.resolve([]),
    deleteRecords: () => Promise.resolve(),
    addChunks: () => Promise.resolve(),
    deleteChunks: () => Promise.resolve(),
    searchChunks: () => Promise.resolve([]),
    truncate: () => Promise.resolve(),
    ...overrides,
  };
}

describe("the help record manager", () => {
  it("throws on createSchema because the migration owns the schema", async () => {
    const manager = createHelpRecordManager(store());
    await expect(manager.createSchema()).rejects.toThrow(/migration/i);
  });

  it("reads the database clock for its run time", async () => {
    const manager = createHelpRecordManager(store({ now: () => Promise.resolve(1234.5) }));
    expect(await manager.getTime()).toBe(1234.5);
  });

  it("updates keys with one group id each and the start time", async () => {
    const calls: Parameters<HelpStores["upsertRecords"]>[] = [];
    const manager = createHelpRecordManager(
      store({
        now: () => Promise.resolve(100),
        upsertRecords: (keys, options) => {
          calls.push([keys, options]);
          return Promise.resolve();
        },
      }),
    );

    await manager.update(["a", "b"], { groupIds: ["g1", null], timeAtLeast: 90 });

    expect(calls).toEqual([[["a", "b"], { groupIds: ["g1", null], timeAtLeast: 90 }]]);
  });

  it("refuses a key list without one group id per key", async () => {
    const manager = createHelpRecordManager(store());
    await expect(manager.update(["a", "b"], { groupIds: ["g1"] })).rejects.toThrow();
  });

  it("refuses a time in the future", async () => {
    const manager = createHelpRecordManager(store({ now: () => Promise.resolve(100) }));
    await expect(manager.update(["a"], { timeAtLeast: 101 })).rejects.toThrow();
  });

  it("delegates existing, listing and deleting keys", async () => {
    const deleted: string[][] = [];
    const manager = createHelpRecordManager(
      store({
        existingRecords: (keys) => Promise.resolve(keys.map((key) => key === "a")),
        listRecordKeys: (options) => Promise.resolve(options.before === 10 ? ["a"] : []),
        deleteRecords: (keys) => {
          deleted.push(keys);
          return Promise.resolve();
        },
      }),
    );

    expect(await manager.exists(["a", "b"])).toEqual([true, false]);
    expect(await manager.listKeys({ before: 10 })).toEqual(["a"]);
    await manager.deleteKeys(["a"]);
    expect(deleted).toEqual([["a"]]);
  });
});
