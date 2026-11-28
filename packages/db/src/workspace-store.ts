import { eq } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { workspace } from "./schema";
import type { WorkspaceRow } from "./schema";

export type WorkspaceStore = {
  findById(id: string): Promise<WorkspaceRow | null>;
  close(): Promise<void>;
};

/**
 * A thin row accessor. The app maps the row onto the capability's port; it does
 * not import a driver, write SQL or open its own connection.
 *
 * `close` ends the pool, including one the store was handed.
 */
export function createWorkspaceStore(source: DatabaseSource): WorkspaceStore {
  const { database, pool } = resolveDatabase(source);

  return {
    async findById(id) {
      const rows = await database.select().from(workspace).where(eq(workspace.id, id)).limit(1);
      return rows.at(0) ?? null;
    },
    close: () => pool.end(),
  };
}
