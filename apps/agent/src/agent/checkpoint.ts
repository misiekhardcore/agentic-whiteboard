import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

export const CHECKPOINT_SCHEMA = "langgraph_checkpoint";

export function createPostgresCheckpointer(url: string): PostgresSaver {
  return PostgresSaver.fromConnString(url, { schema: CHECKPOINT_SCHEMA });
}
