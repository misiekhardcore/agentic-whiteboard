import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { headingAnchor, HELP_PAGE_SLUGS, parseHelpPage } from "@v2/capabilities";
import type { HelpPage } from "@v2/capabilities";

export const HELP_DIR = fileURLToPath(new URL("../../../../docs/help/", import.meta.url));

export const CHUNK_SIZE_TOKENS = 400;

export const CHUNK_OVERLAP_TOKENS = 60;

export const MAX_CHUNK_TOKENS = 512;

export type HelpChunk = {
  content: string;
  title: string;
  heading: string;
  anchor: string;
  url: string;
};

export function wordCount(text: string): number {
  return text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length;
}

export function tokenEstimate(text: string): number {
  return Math.ceil((wordCount(text) * 4) / 3);
}

export async function readHelpPages(directory: string = HELP_DIR): Promise<HelpPage[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith(".md"));
  const known = new Set<string>(HELP_PAGE_SLUGS);
  const unknown = files.filter((name) => !known.has(name.replace(/\.md$/, "")));
  if (unknown.length > 0) {
    throw new Error(`The help corpus has pages without a slug entry: ${unknown.join(", ")}.`);
  }

  const pages: HelpPage[] = [];
  for (const slug of HELP_PAGE_SLUGS) {
    const source = await readFile(join(directory, `${slug}.md`), "utf8");
    pages.push(parseHelpPage(slug, source));
  }

  return pages;
}

type HelpSection = { heading: string; content: string };

function sectionsOf(body: string): HelpSection[] {
  const sections: HelpSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;

  for (const line of body.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading !== null) {
      if (current !== null) {
        sections.push({ heading: current.heading, content: current.lines.join("\n").trim() });
      }
      current = { heading: heading[1] ?? "", lines: [] };
      continue;
    }
    if (current !== null) current.lines.push(line);
  }

  if (current !== null) {
    sections.push({ heading: current.heading, content: current.lines.join("\n").trim() });
  }

  return sections.filter((section) => section.content.length > 0 && section.heading.length > 0);
}

function sentenceWindows(content: string): string[] {
  const sentences = content.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.length > 0);
  const windows: string[] = [];
  let current: string[] = [];

  for (const sentence of sentences) {
    const next = [...current, sentence].join(" ");
    if (current.length > 0 && tokenEstimate(next) > MAX_CHUNK_TOKENS) {
      windows.push(current.join(" "));
      current = [sentence];
    } else {
      current.push(sentence);
    }
  }

  if (current.length > 0) windows.push(current.join(" "));
  return windows;
}

function uniqueAnchor(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }

  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  const anchor = `${base}-${suffix}`;
  used.add(anchor);
  return anchor;
}

export async function chunkHelpPages(pages: readonly HelpPage[]): Promise<HelpChunk[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: CHUNK_SIZE_TOKENS,
    chunkOverlap: CHUNK_OVERLAP_TOKENS,
    keepSeparator: true,
    separators: ["\n\n", "\n", ". ", "! ", "? "],
    lengthFunction: tokenEstimate,
  });

  const chunks: HelpChunk[] = [];

  for (const page of pages) {
    const used = new Set<string>();

    for (const section of sectionsOf(page.body)) {
      const baseAnchor = uniqueAnchor(headingAnchor(section.heading), used);
      const windows = (await splitter.splitText(section.content))
        .map((window) => window.trim())
        .filter((window) => window.length > 0);
      const pieces = windows.flatMap((window) =>
        tokenEstimate(window) > MAX_CHUNK_TOKENS ? sentenceWindows(window) : [window],
      );

      for (const [index, content] of pieces.entries()) {
        const anchor = index === 0 ? baseAnchor : `${baseAnchor}-${index + 1}`;
        chunks.push({
          content,
          title: page.title,
          heading: section.heading,
          anchor,
          url: `/help/${page.slug}#${anchor}`,
        });
      }
    }
  }

  return chunks;
}
