import { isNonEmptyString, isRecord } from "./guards";
import { RoomOwnerError } from "./room-owner";
import type { ContentOp } from "./room-owner";

export const DOC_META_FIELD = "meta";
export const DOC_REVISION_FIELD = "revision";

export type DocBlockKind = "paragraph" | "heading";

export type DocBlock = {
  id: string;
  kind: string;
  level: number | null;
  text: string;
  updatedBy: string | null;
  mediaId: string | null;
};

export type DocBlockWrite = {
  id: string;
  kind: DocBlockKind;
  level: number | null;
  text: string;
};

export type DocMark = {
  type: string;
  attrs?: Record<string, string | number | boolean | null>;
};

export type DocNode = {
  type: string;
  attrs?: Record<string, string | number | boolean | null>;
  text?: string;
  marks?: DocMark[];
  content?: DocNode[];
};

export type DocProjection = { blocks: DocBlock[]; document?: DocNode[] };

export type AppendBlockOp = {
  kind: "append-block";
  payload: { block: DocBlockWrite };
};

export type ReplaceBlockOp = {
  kind: "replace-block";
  payload: { blockId: string; block: DocBlockWrite };
};

export type DocContentOp = AppendBlockOp | ReplaceBlockOp;

export type DocPlanStep =
  | { kind: "append"; block: DocBlockWrite }
  | { kind: "replace"; blockId: string; block: DocBlockWrite };

export const BLOCK_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

const MIN_HEADING_LEVEL = 1;
const MAX_HEADING_LEVEL = 6;

function headingLevel(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < MIN_HEADING_LEVEL || value > MAX_HEADING_LEVEL) return null;
  return value;
}

export function normalizeDocBlockWrite(value: unknown): DocBlockWrite | null {
  if (!isRecord(value)) return null;

  const { id, kind, text } = value;
  if (typeof id !== "string" || !BLOCK_ID_PATTERN.test(id)) return null;
  if (kind !== "paragraph" && kind !== "heading") return null;
  if (typeof text !== "string" || text.length === 0) return null;

  if (kind === "paragraph") {
    return { id, kind, level: null, text };
  }

  const level = headingLevel(value.level);
  return level === null ? null : { id, kind, level, text };
}

export function readDocContentOp(value: ContentOp): DocContentOp | null {
  if (!isRecord(value.payload)) return null;

  if (value.kind === "append-block") {
    const block = normalizeDocBlockWrite(value.payload.block);
    return block === null ? null : { kind: "append-block", payload: { block } };
  }

  if (value.kind === "replace-block") {
    const block = normalizeDocBlockWrite(value.payload.block);
    if (block === null) return null;
    if (value.payload.blockId !== block.id) return null;

    return { kind: "replace-block", payload: { blockId: block.id, block } };
  }

  return null;
}

export function planDocBatch(projection: DocProjection, ops: readonly ContentOp[]): DocPlanStep[] {
  const steps: DocPlanStep[] = [];
  const existingIds = new Set(projection.blocks.map((block) => block.id));
  const knownIds = new Set(existingIds);
  const replacedIds = new Set<string>();

  for (const op of ops) {
    const parsed = readDocContentOp(op);
    if (parsed === null) {
      throw new RoomOwnerError(
        "invalid-input",
        "The batch contains an operation this room cannot apply",
      );
    }

    if (parsed.kind === "append-block") {
      const { block } = parsed.payload;
      if (knownIds.has(block.id)) {
        throw new RoomOwnerError("invalid-input", `Block ${block.id} already exists`);
      }

      knownIds.add(block.id);
      steps.push({ kind: "append", block });
      continue;
    }

    const { blockId, block } = parsed.payload;
    if (!existingIds.has(blockId)) {
      throw new RoomOwnerError("invalid-input", `Block ${blockId} does not exist`);
    }
    if (replacedIds.has(blockId)) {
      throw new RoomOwnerError("invalid-input", `Block ${blockId} is written twice`);
    }

    replacedIds.add(blockId);
    steps.push({ kind: "replace", blockId, block });
  }

  return steps;
}

function isDocBlock(value: unknown): value is DocBlock {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    BLOCK_ID_PATTERN.test(value.id) &&
    isNonEmptyString(value.kind) &&
    (value.level === null || headingLevel(value.level) !== null) &&
    typeof value.text === "string" &&
    (value.updatedBy === null || isNonEmptyString(value.updatedBy)) &&
    (value.mediaId === null || isNonEmptyString(value.mediaId))
  );
}

function isDocAttrs(value: unknown): value is Record<string, string | number | boolean | null> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) =>
        entry === null ||
        typeof entry === "string" ||
        typeof entry === "number" ||
        typeof entry === "boolean",
    )
  );
}

function isDocMark(value: unknown): value is DocMark {
  return (
    isRecord(value) &&
    isNonEmptyString(value.type) &&
    (value.attrs === undefined || isDocAttrs(value.attrs))
  );
}

export function isDocNode(value: unknown): value is DocNode {
  return (
    isRecord(value) &&
    isNonEmptyString(value.type) &&
    (value.attrs === undefined || isDocAttrs(value.attrs)) &&
    (value.text === undefined || typeof value.text === "string") &&
    (value.marks === undefined || (Array.isArray(value.marks) && value.marks.every(isDocMark))) &&
    (value.content === undefined ||
      (Array.isArray(value.content) && value.content.every(isDocNode)))
  );
}

export function isDocProjection(value: unknown): value is DocProjection {
  return (
    isRecord(value) &&
    Array.isArray(value.blocks) &&
    value.blocks.every((block) => isDocBlock(block)) &&
    (value.document === undefined ||
      (Array.isArray(value.document) && value.document.every(isDocNode)))
  );
}
