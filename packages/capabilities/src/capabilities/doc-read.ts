import { isDocProjection } from "@v2/contracts";
import type { DocBlock, Snapshot } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

const blockSchema = z.object({
  id: z.string(),
  kind: z.string(),
  level: z.number().nullable(),
  text: z.string(),
  updatedBy: z.string().nullable(),
});

export const DEFAULT_READ_PAGE = 40;

export const MAX_READ_PAGE = 100;

const viewSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outline") }),
  z.object({
    kind: z.literal("range"),
    fromBlockId: z.string().min(1),
    toBlockId: z.string().min(1),
  }),
  z.object({ kind: z.literal("search"), query: z.string().min(1) }),
]);

type DocView = z.infer<typeof viewSchema>;

function selectBlocks(blocks: readonly DocBlock[], view: DocView): DocBlock[] | null {
  if (view.kind === "outline") return [...blocks];

  if (view.kind === "search") {
    const needle = view.query.toLowerCase();
    return blocks.filter((block) => block.text.toLowerCase().includes(needle));
  }

  const from = blocks.findIndex((block) => block.id === view.fromBlockId);
  const to = blocks.findIndex((block) => block.id === view.toBlockId);
  if (from === -1 || to === -1 || from > to) return null;

  return blocks.slice(from, to + 1);
}

export const docRead = defineCapability<
  { workspaceId: string; view: DocView; limit?: number; cursor?: string },
  { revision: string; blocks: DocBlock[]; nextCursor: string | null; total: number },
  WorkspaceRecord
>({
  name: "doc.read",
  description:
    "Read a workspace document before quoting or changing it: its outline, an identity-addressed range of blocks, or the blocks matching a search. One call returns one page with `nextCursor` for the rest, and `total` says how many blocks matched.",
  input: z.object({
    workspaceId: z.string().min(1),
    view: viewSchema,
    limit: z.number().int().min(1).max(MAX_READ_PAGE).optional(),
    cursor: z.string().min(1).optional(),
  }),
  output: z.object({
    revision: z.string(),
    blocks: z.array(blockSchema),
    nextCursor: z.string().nullable(),
    total: z.number().int().nonnegative(),
  }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.read", workspace) ? workspace : null;
  },
  run: async (context, input, workspace) => {
    let snapshot: Snapshot;
    try {
      snapshot = await context.rooms.snapshot({
        kind: "doc",
        id: workspace.docRoomId,
        accountId: workspace.accountId,
      });
    } catch {
      return refusal("unavailable", "The document is unavailable right now.");
    }

    if (!isDocProjection(snapshot.content)) {
      return refusal("unavailable", "The document service returned no readable content.");
    }

    const blocks = selectBlocks(snapshot.content.blocks, input.view);
    if (blocks === null) {
      return refusal("not-found", "That block is no longer in the document.");
    }

    const start = input.cursor === undefined ? 0 : indexAfter(blocks, input.cursor);
    if (start === null) return refusal("not-found", "That page is no longer in the document.");

    const limit = input.limit ?? DEFAULT_READ_PAGE;
    const page = blocks.slice(start, start + limit);
    const last = page.at(-1);

    return success({
      revision: snapshot.revision,
      blocks: page,
      nextCursor: last === undefined || start + limit >= blocks.length ? null : last.id,
      total: blocks.length,
    });
  },
});

function indexAfter(blocks: readonly DocBlock[], cursor: string): number | null {
  const index = blocks.findIndex((block) => block.id === cursor);
  return index === -1 ? null : index + 1;
}
