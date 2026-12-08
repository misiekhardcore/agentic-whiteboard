import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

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
