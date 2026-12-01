import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

/**
 * This is the only module in the agent service that constructs a pool; the
 * boundary suite allows exactly this file.
 */
export const CHECKPOINT_SCHEMA = "langgraph_checkpoint";

export function databaseUrlFromEnvironment(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const url = env.DATABASE_URL;
  return url === undefined || url.length === 0 ? undefined : url;
}

export function createPostgresCheckpointer(url: string): PostgresSaver {
  return PostgresSaver.fromConnString(url, { schema: CHECKPOINT_SCHEMA });
}
