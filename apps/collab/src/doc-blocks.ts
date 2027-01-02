import { randomUUID } from "node:crypto";

import {
  actorReference,
  DOC_META_FIELD,
  DOC_REVISION_FIELD,
  isRecord,
  planDocBatch,
  RoomOwnerError,
} from "@v2/contracts";
import type {
  Actor,
  ContentOp,
  DocBlock,
  DocBlockWrite,
  DocMark,
  DocNode,
  DocPlanStep,
  DocProjection,
} from "@v2/contracts";
import * as Y from "yjs";

export const DOC_BLOCKS_FIELD = "default";

export const DOC_APPLIED_OPS = "appliedOps";

export const DOC_META = DOC_META_FIELD;

export const REVISION_ORIGIN = "revision";

const META_REVISION = DOC_REVISION_FIELD;
const META_REVOKED = "revoked";

export function isRevisionOrigin(origin: unknown): boolean {
  if (origin === REVISION_ORIGIN || origin === "revoke" || origin === "assign-block-ids") {
    return true;
  }

  return typeof origin === "string" && origin.startsWith("apply:");
}

type ApplyOutcome = {
  revision: number;
  applied: number;
  added: string[];
  modified: string[];
};

export function revisionOf(doc: Y.Doc): number {
  const revision = doc.getMap(DOC_META).get(META_REVISION);
  return typeof revision === "number" ? revision : 0;
}

export function isRevoked(doc: Y.Doc): boolean {
  return doc.getMap(DOC_META).get(META_REVOKED) === true;
}

export function revokeDoc(doc: Y.Doc): void {
  doc.transact(() => {
    doc.getMap(DOC_META).set(META_REVOKED, true);
  }, "revoke");
}

export function restoreDoc(doc: Y.Doc): void {
  doc.transact(() => {
    doc.getMap(DOC_META).set(META_REVOKED, false);
  }, "revoke");
}

function setHeadingLevel(element: Y.XmlElement, level: number): void {
  element.setAttribute("level", String(level));
}

function textOf(node: Y.XmlElement | Y.XmlText): string {
  if (node instanceof Y.XmlText) return String(node.toString());

  return node
    .toArray()
    .map((child) => {
      if (child instanceof Y.XmlText || child instanceof Y.XmlElement) return textOf(child);
      return "";
    })
    .join("");
}

function headingLevelOf(element: Y.XmlElement): number | null {
  const raw: unknown = element.getAttribute("level");
  const level = typeof raw === "number" ? raw : Number(raw);

  return Number.isInteger(level) && level >= 1 && level <= 6 ? level : null;
}

function blockIdOf(element: Y.XmlElement): string | null {
  const explicit: unknown = element.getAttribute("blockId");
  return typeof explicit === "string" && explicit.length > 0 ? explicit : null;
}

function mediaIdOf(element: Y.XmlElement): string | null {
  const mediaId: unknown = element.getAttribute("mediaId");
  return typeof mediaId === "string" && mediaId.length > 0 ? mediaId : null;
}

function blockOf(element: Y.XmlElement): DocBlock {
  const id = blockIdOf(element);
  if (id === null) {
    throw new Error("A document block has no blockId; assign one before projecting the document.");
  }

  const updatedBy: unknown = element.getAttribute("updatedBy");

  return {
    id,
    kind: element.nodeName,
    level: element.nodeName === "heading" ? headingLevelOf(element) : null,
    text: textOf(element),
    updatedBy: typeof updatedBy === "string" && updatedBy.length > 0 ? updatedBy : null,
    mediaId: mediaIdOf(element),
  };
}

function topLevelBlocks(fragment: Y.XmlFragment, identifiedOnly: boolean): DocBlock[] {
  const blocks: DocBlock[] = [];
  for (const node of fragment.toArray()) {
    if (!(node instanceof Y.XmlElement)) continue;
    if (identifiedOnly && blockIdOf(node) === null) continue;
    blocks.push(blockOf(node));
  }
  return blocks;
}

export function projectBlocks(fragment: Y.XmlFragment): DocBlock[] {
  return topLevelBlocks(fragment, false);
}

export function projectIdentifiedBlocks(fragment: Y.XmlFragment): DocBlock[] {
  return topLevelBlocks(fragment, true);
}

type DocAttrs = NonNullable<DocNode["attrs"]>;

function primitiveAttrsOf(value: unknown): DocAttrs {
  if (!isRecord(value)) return {};

  const attrs: DocAttrs = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      entry === null ||
      typeof entry === "string" ||
      typeof entry === "number" ||
      typeof entry === "boolean"
    ) {
      attrs[key] = entry;
    }
  }
  return attrs;
}

function markNameOf(attribute: string): string {
  return attribute.replace(/--[A-Za-z0-9+/=]{8}$/, "");
}

function marksOf(attributes: unknown): DocMark[] {
  if (!isRecord(attributes)) return [];

  const marks: DocMark[] = [];
  for (const [attribute, value] of Object.entries(attributes)) {
    if (attribute === "ychange") continue;
    marks.push({ type: markNameOf(attribute), attrs: primitiveAttrsOf(value) });
  }
  return marks;
}

function textNodesOf(text: Y.XmlText): DocNode[] {
  const nodes: DocNode[] = [];
  const deltas: unknown = text.toDelta();
  if (!Array.isArray(deltas)) return nodes;

  for (const delta of deltas) {
    if (!isRecord(delta) || typeof delta.insert !== "string") continue;

    const marks = marksOf(delta.attributes);
    const node: DocNode = { type: "text", text: delta.insert };
    if (marks.length > 0) node.marks = marks;
    nodes.push(node);
  }

  return nodes;
}

function elementNodeOf(element: Y.XmlElement): DocNode {
  const attrs = primitiveAttrsOf(element.getAttributes());
  const content: DocNode[] = [];

  for (const child of element.toArray()) {
    if (child instanceof Y.XmlElement) content.push(elementNodeOf(child));
    else if (child instanceof Y.XmlText) content.push(...textNodesOf(child));
  }

  const node: DocNode = { type: element.nodeName };
  if (Object.keys(attrs).length > 0) node.attrs = attrs;
  if (content.length > 0) node.content = content;
  return node;
}

function projectionOf(fragment: Y.XmlFragment, identifiedOnly: boolean): DocProjection {
  const blocks: DocBlock[] = [];
  const document: DocNode[] = [];

  for (const node of fragment.toArray()) {
    if (node instanceof Y.XmlElement) {
      if (!identifiedOnly || blockIdOf(node) !== null) blocks.push(blockOf(node));
      document.push(elementNodeOf(node));
    } else if (node instanceof Y.XmlText) {
      document.push(...textNodesOf(node));
    }
  }

  return { blocks, document };
}

export function projectDocContent(doc: Y.Doc): DocProjection {
  return projectionOf(doc.getXmlFragment(DOC_BLOCKS_FIELD), false);
}

export function projectIdentifiedContent(doc: Y.Doc): DocProjection {
  return projectionOf(doc.getXmlFragment(DOC_BLOCKS_FIELD), true);
}

export function ensureBlockIds(doc: Y.Doc): boolean {
  const fragment = doc.getXmlFragment(DOC_BLOCKS_FIELD);
  const missing = fragment
    .toArray()
    .some((node) => node instanceof Y.XmlElement && blockIdOf(node) === null);

  if (!missing) return false;

  doc.transact(() => {
    for (const node of fragment.toArray()) {
      if (node instanceof Y.XmlElement && blockIdOf(node) === null) {
        node.setAttribute("blockId", `block_${randomUUID()}`);
      }
    }
  }, "assign-block-ids");

  return true;
}

function findBlockElement(fragment: Y.XmlFragment, blockId: string): Y.XmlElement | null {
  for (const node of fragment.toArray()) {
    if (node instanceof Y.XmlElement && blockIdOf(node) === blockId) return node;
  }

  return null;
}

export function createBlockElement(block: DocBlockWrite, writtenBy: string | null): Y.XmlElement {
  const element = new Y.XmlElement(block.kind);
  element.setAttribute("blockId", block.id);
  if (writtenBy !== null) element.setAttribute("updatedBy", writtenBy);
  if (block.kind === "heading") setHeadingLevel(element, block.level ?? 2);

  const text = new Y.XmlText();
  text.insert(0, block.text);
  element.insert(0, [text]);

  return element;
}

function applyStep(fragment: Y.XmlFragment, step: DocPlanStep, writtenBy: string): void {
  if (step.kind === "append") {
    fragment.push([createBlockElement(step.block, writtenBy)]);
    return;
  }

  const { blockId, block } = step;
  const target = findBlockElement(fragment, blockId);
  if (target === null) {
    throw new RoomOwnerError("invalid-input", `Block ${blockId} disappeared while applying`);
  }

  if (target.nodeName === block.kind) {
    const firstChild = target.length > 0 ? target.get(0) : null;
    if (firstChild instanceof Y.XmlText) {
      firstChild.delete(0, firstChild.length);
      firstChild.insert(0, block.text);
    } else {
      target.delete(0, target.length);
      const text = new Y.XmlText();
      text.insert(0, block.text);
      target.insert(0, [text]);
    }

    target.setAttribute("blockId", block.id);
    target.setAttribute("updatedBy", writtenBy);
    if (block.kind === "heading") setHeadingLevel(target, block.level ?? 2);
    else target.removeAttribute("level");
    return;
  }

  const index = fragment.toArray().indexOf(target);
  if (index === -1) {
    throw new RoomOwnerError("invalid-input", `Block ${blockId} disappeared while applying`);
  }

  fragment.delete(index, 1);
  fragment.insert(index, [createBlockElement(block, writtenBy)]);
}

export function applyDocOps(
  doc: Y.Doc,
  input: { actor: Actor; idempotencyKey: string; ops: readonly ContentOp[] },
): ApplyOutcome {
  if (isRevoked(doc)) {
    throw new RoomOwnerError("read-only", "This document room was revoked");
  }

  const appliedOps = doc.getMap<number>(DOC_APPLIED_OPS);
  if (appliedOps.has(input.idempotencyKey)) {
    return { revision: revisionOf(doc), applied: 0, added: [], modified: [] };
  }

  if (input.ops.length === 0) {
    return { revision: revisionOf(doc), applied: 0, added: [], modified: [] };
  }

  ensureBlockIds(doc);

  const fragment = doc.getXmlFragment(DOC_BLOCKS_FIELD);
  const plan = planDocBatch({ blocks: projectBlocks(fragment) }, input.ops);
  const writtenBy = actorReference(input.actor);
  let revision = revisionOf(doc);

  doc.transact(() => {
    for (const step of plan) applyStep(fragment, step, writtenBy);

    revision = revisionOf(doc) + 1;
    doc.getMap(DOC_META).set(META_REVISION, revision);
    appliedOps.set(input.idempotencyKey, revision);
  }, `apply:${writtenBy}`);

  return {
    revision,
    applied: plan.length,
    added: plan.flatMap((step) => (step.kind === "append" ? [step.block.id] : [])),
    modified: plan.flatMap((step) => (step.kind === "replace" ? [step.blockId] : [])),
  };
}
