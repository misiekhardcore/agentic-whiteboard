import type { Actor } from "./actor";
import { RoomOwnerError } from "./room-owner";
import type { ContentOp } from "./room-owner";

export const CANVAS_META_FIELD = "meta";
export const CANVAS_REVISION_FIELD = "revision";

export type CanvasNodeKind = "shape" | "text";

export type CanvasNode = {
  id: string;
  kind: string;
  x: number;
  y: number;
  text: string | null;
  updatedBy: string | null;
};

export type CanvasEdge = {
  id: string;
  from: string;
  to: string;
  updatedBy: string | null;
};

export type CanvasProjection = { nodes: CanvasNode[]; edges: CanvasEdge[] };

export type CanvasNodeWrite = {
  id: string;
  kind: CanvasNodeKind;
  x: number;
  y: number;
  text: string | null;
};

export type CanvasEdgeWrite = {
  id: string;
  from: string;
  to: string;
};

export type AddNodeOp = {
  kind: "add-node";
  payload: { node: CanvasNodeWrite };
};

export type ReplaceNodeOp = {
  kind: "replace-node";
  payload: { nodeId: string; node: CanvasNodeWrite };
};

export type AddEdgeOp = {
  kind: "add-edge";
  payload: { edge: CanvasEdgeWrite };
};

export type ReplaceEdgeOp = {
  kind: "replace-edge";
  payload: { edgeId: string; edge: CanvasEdgeWrite };
};

export type CanvasContentOp = AddNodeOp | ReplaceNodeOp | AddEdgeOp | ReplaceEdgeOp;

export type CanvasPlanStep =
  | { kind: "add-node"; node: CanvasNodeWrite }
  | { kind: "replace-node"; nodeId: string; node: CanvasNodeWrite }
  | { kind: "add-edge"; edge: CanvasEdgeWrite }
  | { kind: "replace-edge"; edgeId: string; edge: CanvasEdgeWrite };

export const CANVAS_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

const MIN_COORD = -100000;
const MAX_COORD = 100000;

export function actorReference(actor: Actor): string {
  return actor.type === "user" ? `user:${actor.userId}` : `agent:${actor.runId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function isActor(value: unknown): value is Actor {
  if (!isRecord(value)) return false;
  if (value.type === "user") {
    return (
      isNonEmptyString(value.userId) &&
      isNonEmptyString(value.accountId) &&
      value.runId === undefined
    );
  }
  if (value.type === "agent") {
    return (
      isNonEmptyString(value.runId) &&
      isNonEmptyString(value.accountId) &&
      isNonEmptyString(value.requestedByUserId)
    );
  }
  return false;
}

function coord(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < MIN_COORD || value > MAX_COORD) return null;
  return value;
}

export function normalizeCanvasNodeWrite(value: unknown): CanvasNodeWrite | null {
  if (!isRecord(value)) return null;

  const { id, kind, x, y, text } = value;
  if (typeof id !== "string" || !CANVAS_ID_PATTERN.test(id)) return null;
  if (kind !== "shape" && kind !== "text") return null;
  const cx = coord(x);
  const cy = coord(y);
  if (cx === null || cy === null) return null;
  if (text !== null && typeof text !== "string") return null;

  return { id, kind, x: cx, y: cy, text: text === null ? null : text };
}

export function normalizeCanvasEdgeWrite(value: unknown): CanvasEdgeWrite | null {
  if (!isRecord(value)) return null;

  const { id, from, to } = value;
  if (typeof id !== "string" || !CANVAS_ID_PATTERN.test(id)) return null;
  if (typeof from !== "string" || !CANVAS_ID_PATTERN.test(from)) return null;
  if (typeof to !== "string" || !CANVAS_ID_PATTERN.test(to)) return null;

  return { id, from, to };
}

export function readCanvasContentOp(value: ContentOp): CanvasContentOp | null {
  if (!isRecord(value.payload)) return null;

  if (value.kind === "add-node") {
    const node = normalizeCanvasNodeWrite(value.payload.node);
    return node === null ? null : { kind: "add-node", payload: { node } };
  }

  if (value.kind === "replace-node") {
    const node = normalizeCanvasNodeWrite(value.payload.node);
    if (node === null) return null;
    if (value.payload.nodeId !== node.id) return null;
    return { kind: "replace-node", payload: { nodeId: node.id, node } };
  }

  if (value.kind === "add-edge") {
    const edge = normalizeCanvasEdgeWrite(value.payload.edge);
    return edge === null ? null : { kind: "add-edge", payload: { edge } };
  }

  if (value.kind === "replace-edge") {
    const edge = normalizeCanvasEdgeWrite(value.payload.edge);
    if (edge === null) return null;
    if (value.payload.edgeId !== edge.id) return null;
    return { kind: "replace-edge", payload: { edgeId: edge.id, edge } };
  }

  return null;
}

export function planCanvasBatch(
  projection: CanvasProjection,
  ops: readonly ContentOp[],
): CanvasPlanStep[] {
  const steps: CanvasPlanStep[] = [];
  const existingNodeIds = new Set(projection.nodes.map((node) => node.id));
  const existingEdgeIds = new Set(projection.edges.map((edge) => edge.id));
  const knownNodeIds = new Set(existingNodeIds);
  const knownEdgeIds = new Set(existingEdgeIds);
  const replacedNodeIds = new Set<string>();
  const replacedEdgeIds = new Set<string>();

  for (const op of ops) {
    const parsed = readCanvasContentOp(op);
    if (parsed === null) {
      throw new RoomOwnerError(
        "invalid-ops",
        "The batch contains an operation this room cannot apply",
      );
    }

    if (parsed.kind === "add-node") {
      const { node } = parsed.payload;
      if (knownNodeIds.has(node.id)) {
        throw new RoomOwnerError("invalid-ops", `Node ${node.id} already exists`);
      }
      knownNodeIds.add(node.id);
      steps.push({ kind: "add-node", node });
      continue;
    }

    if (parsed.kind === "replace-node") {
      const { nodeId, node } = parsed.payload;
      if (!existingNodeIds.has(nodeId)) {
        throw new RoomOwnerError("invalid-ops", `Node ${nodeId} does not exist`);
      }
      if (replacedNodeIds.has(nodeId)) {
        throw new RoomOwnerError("invalid-ops", `Node ${nodeId} is written twice`);
      }
      replacedNodeIds.add(nodeId);
      steps.push({ kind: "replace-node", nodeId, node });
      continue;
    }

    if (parsed.kind === "add-edge") {
      const { edge } = parsed.payload;
      if (knownEdgeIds.has(edge.id)) {
        throw new RoomOwnerError("invalid-ops", `Edge ${edge.id} already exists`);
      }
      knownEdgeIds.add(edge.id);
      steps.push({ kind: "add-edge", edge });
      continue;
    }

    const { edgeId, edge } = parsed.payload;
    if (!existingEdgeIds.has(edgeId)) {
      throw new RoomOwnerError("invalid-ops", `Edge ${edgeId} does not exist`);
    }
    if (replacedEdgeIds.has(edgeId)) {
      throw new RoomOwnerError("invalid-ops", `Edge ${edgeId} is written twice`);
    }
    replacedEdgeIds.add(edgeId);
    steps.push({ kind: "replace-edge", edgeId, edge });
  }

  return steps;
}

function isCanvasNode(value: unknown): value is CanvasNode {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    CANVAS_ID_PATTERN.test(value.id) &&
    isNonEmptyString(value.kind) &&
    typeof value.x === "number" &&
    typeof value.y === "number" &&
    (value.text === null || typeof value.text === "string") &&
    (value.updatedBy === null || isNonEmptyString(value.updatedBy))
  );
}

function isCanvasEdge(value: unknown): value is CanvasEdge {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    CANVAS_ID_PATTERN.test(value.id) &&
    typeof value.from === "string" &&
    CANVAS_ID_PATTERN.test(value.from) &&
    typeof value.to === "string" &&
    CANVAS_ID_PATTERN.test(value.to) &&
    (value.updatedBy === null || isNonEmptyString(value.updatedBy))
  );
}

export function isCanvasProjection(value: unknown): value is CanvasProjection {
  return (
    isRecord(value) &&
    Array.isArray(value.nodes) &&
    value.nodes.every((node) => isCanvasNode(node)) &&
    Array.isArray(value.edges) &&
    value.edges.every((edge) => isCanvasEdge(edge))
  );
}
