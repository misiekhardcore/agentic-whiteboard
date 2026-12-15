import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { headingAnchor } from "@v2/capabilities";
import type { HelpPage } from "@v2/capabilities";

export const CHUNK_SIZE_TOKENS = 400;

export const CHUNK_OVERLAP_TOKENS = 60;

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

      for (const [index, content] of windows.entries()) {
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
