import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

export const CHECKPOINT_SCHEMA = "langgraph_checkpoint";

export async function setupCheckpointSchema(url: string): Promise<void> {
  const checkpointer = PostgresSaver.fromConnString(url, { schema: CHECKPOINT_SCHEMA });

  try {
    await checkpointer.setup();
  } finally {
    await checkpointer.end();
  }
}
