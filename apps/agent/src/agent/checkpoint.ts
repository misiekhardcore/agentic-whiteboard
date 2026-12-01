import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

/**
 * The graph's transcript lives in the checkpointer's own schema. This is the
 * only module in the agent service that constructs its pool; the boundary suite
 * allows exactly this file. The schema itself is created by the migration
 * pipeline in `@v2/db`, never at service boot.
 */
export const CHECKPOINT_SCHEMA = "langgraph_checkpoint";

const LOCAL_DATABASE_URL = "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

export function databaseUrlFromEnvironment(
  env: Record<string, string | undefined> = process.env,
): string {
  const url = env.DATABASE_URL;
  return url === undefined || url.length === 0 ? LOCAL_DATABASE_URL : url;
}

export function createPostgresCheckpointer(url: string): PostgresSaver {
  return PostgresSaver.fromConnString(url, { schema: CHECKPOINT_SCHEMA });
}
