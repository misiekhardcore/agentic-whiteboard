import { HELP_RESULT_LIMIT } from "@v2/capabilities";
import type { HelpPage } from "@v2/capabilities";
import type { HelpStores } from "@v2/db";

import { readHelpPages } from "./corpus";
import type { HelpEmbeddings } from "./embeddings";
import { indexHelpCorpus } from "./indexing";
import { createHelpSearcher } from "./vector-store";

export type HelpCommand =
  { action: "index" } | { action: "reset" } | { action: "search"; query: string };

export type SearchPassage = {
  title: string;
  url: string;
  score: number;
};

export function parseHelpCommand(args: readonly string[]): HelpCommand {
  const [action, ...rest] = args;

  if (action === "index") return { action: "index" };
  if (action === "reset") return { action: "reset" };

  if (action === "search") {
    const query = rest.join(" ").trim();
    if (query.length === 0) {
      throw new Error('The search command needs a question: pnpm help:search "<question>".');
    }
    return { action: "search", query };
  }

  throw new Error("Use help:index, help:search or help:reset.");
}

export function formatSearchResults(passages: readonly SearchPassage[]): string {
  if (passages.length === 0) return "No help pages matched.";

  return passages
    .map(
      (passage, index) =>
        `${index + 1}. ${passage.score.toFixed(3)}  ${passage.title}  ${passage.url}`,
    )
    .join("\n");
}

export async function runHelpCommand(input: {
  command: HelpCommand;
  pages?: readonly HelpPage[];
  store: HelpStores;
  embeddings: HelpEmbeddings;
  stdout: (line: string) => void;
}): Promise<void> {
  const { command, store, embeddings, stdout } = input;

  if (command.action === "search") {
    const searcher = createHelpSearcher({
      store,
      embeddingModel: embeddings.model,
      documentEmbeddings: embeddings.document,
      queryEmbeddings: embeddings.query,
    });
    const passages = await searcher.search({
      query: command.query,
      limit: HELP_RESULT_LIMIT,
      floor: 0,
    });
    stdout(formatSearchResults(passages));
    return;
  }

  if (command.action === "reset") await store.truncate();

  const pages = input.pages ?? (await readHelpPages());
  const result = await indexHelpCorpus({
    pages,
    store,
    embeddings: embeddings.document,
    embeddingModel: embeddings.model,
  });

  stdout(
    `${command.action === "reset" ? "Reset and indexed" : "Indexed"} help pages: added ${result.numAdded}, updated ${result.numUpdated}, skipped ${result.numSkipped}, deleted ${result.numDeleted}.`,
  );
}
