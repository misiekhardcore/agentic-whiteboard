import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { mediaStores } from "./media-store";
import type { MediaDatabase, MediaStores } from "./media-store";
import { user } from "./schema";

const clients: PGlite[] = [];
let store: MediaStores;

const row = {
  id: "media-1",
  uploadedByUserId: "user-ada",
  accountId: "account-1",
  contentType: "image/png",
  byteSize: 12,
  storageKey: "media-1",
};

beforeEach(async () => {
  const client = new PGlite({ extensions: { vector } });
  clients.push(client);
  const database = drizzle(client);

  await migrate(database, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });

  await database.insert(user).values({ id: "user-ada", name: "Ada", email: "ada@example.com" });

  store = mediaStores(database as unknown as MediaDatabase);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe("the media row store", () => {
  it("reads back the row it stored", async () => {
    await store.insert(row);

    await expect(store.findById(row.id)).resolves.toMatchObject(row);
    await expect(store.findById("media-missing")).resolves.toBeNull();
  });

  it("removes a row so an address stops resolving", async () => {
    await store.insert(row);
    await store.remove(row.id);

    await expect(store.findById(row.id)).resolves.toBeNull();
  });

  it("refuses a second row for one storage key", async () => {
    await store.insert(row);

    await expect(store.insert({ ...row, id: "media-2" })).rejects.toThrow();
  });
});
