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
  throw new Error("GEMINI_API_KEY is required: the help index embeds every chunk with it.");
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
