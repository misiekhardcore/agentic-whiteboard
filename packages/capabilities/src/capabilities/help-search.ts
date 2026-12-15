import { z } from "zod";

import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const HELP_RESULT_LIMIT = 5;

export const HELP_SIMILARITY_FLOOR = 0.5;

const MAX_QUERY_LENGTH = 1000;

const EXCERPT_LENGTH = 240;

export type HelpPassage = {
  id: string;
  title: string;
  excerpt: string;
  url: string;
  score: number;
};

function excerptOf(content: string): string {
  const text = content.trim().replace(/\s+/g, " ");
  if (text.length <= EXCERPT_LENGTH) return text;
  return `${text.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…`;
}

export const helpSearch = defineCapability<
  { query: string },
  { passages: HelpPassage[] },
  undefined
>({
  name: "help.search",
  description:
    "Search the product's help pages for how WorkspAIce works. Use it for product questions and cite the pages you read in a From: line. A tool that already returns a fixed answer keeps that answer.",
  input: z.object({ query: z.string().trim().min(1).max(MAX_QUERY_LENGTH) }),
  run: async (context, input) => {
    let rows;
    try {
      rows = await context.help.search({
        query: input.query,
        limit: HELP_RESULT_LIMIT,
        floor: HELP_SIMILARITY_FLOOR,
      });
    } catch {
      return refusal("unavailable", "The help pages are unavailable right now.", {
        hint: "Tell the person the help pages could not be searched; do not answer from memory.",
      });
    }

    const passages = rows
      .filter((row) => row.score >= HELP_SIMILARITY_FLOOR)
      .sort((left, right) => right.score - left.score)
      .slice(0, HELP_RESULT_LIMIT)
      .map((row) => ({
        id: row.id,
        title: row.title,
        excerpt: excerptOf(row.content),
        url: row.url,
        score: row.score,
      }));

    return success({ passages });
  },
});
