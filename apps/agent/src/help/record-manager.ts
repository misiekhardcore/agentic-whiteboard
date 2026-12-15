import type {
  ListKeyOptions,
  RecordManagerInterface,
  UpdateOptions,
} from "@langchain/core/indexing";
import type { HelpStores } from "@v2/db";

export type HelpRecordStore = Pick<
  HelpStores,
  "now" | "upsertRecords" | "existingRecords" | "listRecordKeys" | "deleteRecords"
>;

export function createHelpRecordManager(store: HelpRecordStore): RecordManagerInterface {
  return {
    createSchema: () =>
      Promise.reject(new Error("The help index schema is owned by the database migration.")),

    getTime: () => store.now(),

    async update(keys: string[], updateOptions: UpdateOptions = {}) {
      if (keys.length === 0) return;

      const groupIds = updateOptions.groupIds ?? keys.map(() => null);
      if (groupIds.length !== keys.length) {
        throw new Error("The record manager needs one group id per key.");
      }

      if (updateOptions.timeAtLeast !== undefined) {
        const now = await store.now();
        if (now < updateOptions.timeAtLeast) {
          throw new Error("The record manager's clock is earlier than the requested update time.");
        }
      }

      await store.upsertRecords(keys, {
        groupIds,
        ...(updateOptions.timeAtLeast === undefined
          ? {}
          : { timeAtLeast: updateOptions.timeAtLeast }),
      });
    },

    exists: (keys: string[]) => store.existingRecords(keys),

    listKeys: (options: ListKeyOptions) => store.listRecordKeys(options),

    deleteKeys: (keys: string[]) => store.deleteRecords(keys),
  };
}
