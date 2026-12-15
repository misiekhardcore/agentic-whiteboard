import type { HelpStores } from "@v2/db";
import { describe, expect, it } from "vitest";

import { memoryHelpStore } from "../test-support/memory-help-store";

import { createHelpRecordManager } from "./record-manager";

describe("the help record manager", () => {
  it("throws on createSchema because the migration owns the schema", async () => {
    const manager = createHelpRecordManager(memoryHelpStore());
    await expect(manager.createSchema()).rejects.toThrow(/migration/i);
  });

  it("reads the database clock for its run time", async () => {
    const store = memoryHelpStore();
    store.now = () => Promise.resolve(1234.5);
    const manager = createHelpRecordManager(store);
    expect(await manager.getTime()).toBe(1234.5);
  });

  it("updates keys with one group id each and the start time", async () => {
    const calls: Parameters<HelpStores["upsertRecords"]>[] = [];
    const store = memoryHelpStore();
    store.upsertRecords = (keys, options) => {
      calls.push([keys, options]);
      return Promise.resolve();
    };
    const manager = createHelpRecordManager(store);

    await manager.update(["a", "b"], { groupIds: ["g1", null], timeAtLeast: 90 });

    expect(calls).toEqual([[["a", "b"], { groupIds: ["g1", null], timeAtLeast: 90 }]]);
  });

  it("refuses a time in the future", async () => {
    const store = memoryHelpStore();
    store.now = () => Promise.resolve(100);
    const manager = createHelpRecordManager(store);
    await expect(manager.update(["a"], { timeAtLeast: 101 })).rejects.toThrow();
  });

  it("delegates existing, listing and deleting keys", async () => {
    const store = memoryHelpStore();
    await store.upsertRecords(["a"], { groupIds: ["g1"] });
    const manager = createHelpRecordManager(store);

    expect(await manager.exists(["a", "b"])).toEqual([true, false]);
    expect(await manager.listKeys({ limit: 1 })).toEqual(["a"]);
    await manager.deleteKeys(["a"]);
    expect(store.records.has("a")).toBe(false);
  });
});
