import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { required } from "@v2/config/env/read";
import { createHelpStore } from "@v2/db";

import { parseHelpCommand, runHelpCommand } from "./cli";
import { helpEmbeddingsFromEnvironment } from "./embeddings";

loadEnvironment(fileURLToPath(new URL("../../../../", import.meta.url)));

const command = parseHelpCommand(process.argv.slice(2));
const embeddings = helpEmbeddingsFromEnvironment(process.env);
if (embeddings === null) {
  throw new Error(
    "RAG_AI_PROVIDER and RAG_AI_MODEL are required: the help index embeds every chunk with them.",
  );
}

const store = createHelpStore(
  required(process.env, "DATABASE_URL", "the help index lives in the v2 database."),
);

try {
  await runHelpCommand({
    command,
    store,
    embeddings,
    stdout: (line) => console.log(line),
  });
} finally {
  await store.close();
}
