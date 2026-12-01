import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

/**
 * This is the only module in the agent service that constructs a pool; the
 * boundary suite allows exactly this file.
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
