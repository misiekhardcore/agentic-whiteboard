import type { DatabaseSync } from "node:sqlite";

import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from "@tldraw/sync-core";
import { createShapeId, createTLSchema, PageRecordType, toRichText } from "@tldraw/tlschema";
import type {
  TLArrowShape,
  TLArrowShapeProps,
  TLGeoShape,
  TLGeoShapeProps,
} from "@tldraw/tlschema";
import { actorReference, isCanvasProjection, planCanvasBatch, RoomOwnerError } from "@v2/contracts";
import type {
  ApplyInput,
  ApplyResult,
  CanvasEdge,
  CanvasNode,
  CanvasProjection,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";

export type CanvasRoomState = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  revision: number;
  applied: Record<string, number>;
  revoked: boolean;
};

export type CanvasRoom = {
  /** The tldraw room shared with the live socket. */
  room: TLSocketRoom;
  /** The canvas owner for that room. */
  owner: TldrawCanvasRoom;
  /** The database file behind the room. */
  db: DatabaseSync;
  /** Releases the lease and closes the database file. */
  close(): void;
};

const DOCUMENT_ID = "document:document";
const META_FIELD = "canvas";
const CANVAS_PAGE_ID = PageRecordType.createId("page");
// Any valid fractional index works: the server never reorders shapes and the
// board's own ordering is by geometry rather than this key.
const SHAPE_INDEX = "a1" as TLGeoShape["index"];

export type TldrawCanvasRoomOptions = {
  room: TLSocketRoom;
  roomId: string;
  accountId: string;
  /** Content a fresh room starts from; absent means an empty diagram. */
  initialContent?: CanvasProjection;
};

/**
 * A canvas room owner whose content lives in tldraw's own records. The
 * projection is kept on the document record so a snapshot is one read, and
 * nodes and edges are mirrored as shapes so a live board shows a server edit
 * the moment the transaction commits.
 */
export class TldrawCanvasRoom {
  readonly reference: RoomRef;
  private readonly room: TLSocketRoom;

  constructor(options: TldrawCanvasRoomOptions) {
    this.room = options.room;
    this.reference = { kind: "canvas", id: options.roomId, accountId: options.accountId };
    this.seed(options.initialContent ?? { nodes: [], edges: [] });
  }

  private seed(content: CanvasProjection): void {
    if (this.readState() !== null) return;

    this.room.storage.transaction((txn) => {
      const document = txn.get(DOCUMENT_ID) as Record<string, unknown> | undefined;
      if (document === undefined) return;

      const state: CanvasRoomState = {
        nodes: content.nodes,
        edges: content.edges,
        revision: 1,
        applied: {},
        revoked: false,
      };

      txn.set(DOCUMENT_ID, {
        ...document,
        meta: { ...(document.meta as Record<string, unknown>), [META_FIELD]: state },
      } as never);
    });
  }

  private readState(): CanvasRoomState | null {
    const snapshot = this.room.getCurrentSnapshot();
    const document = snapshot.documents.find((entry) => entry.state.id === DOCUMENT_ID);
    if (document === undefined) return null;

    const meta = (document.state as { meta?: Record<string, unknown> }).meta ?? {};
    const raw = meta[META_FIELD];
    if (raw === undefined) return null;

    return normalizeState(raw);
  }

  private requireState(): CanvasRoomState {
    const state = this.readState();
    if (state === null) {
      throw new RoomOwnerError("room-not-found", "That canvas room has no content.");
    }
    return state;
  }

  snapshot(): Promise<Snapshot> {
    const state = this.requireState();
    return Promise.resolve({
      room: this.reference,
      revision: `rev-${state.revision}`,
      content: { nodes: state.nodes, edges: state.edges },
    });
  }

  async apply(input: ApplyInput): Promise<ApplyResult> {
    const state = this.requireState();

    if (state.revoked) {
      throw new RoomOwnerError("room-revoked", "This canvas room was revoked.");
    }

    const replayed = state.applied[input.idempotencyKey];
    if (replayed !== undefined) {
      return { revision: `rev-${replayed}`, applied: 0 };
    }

    const projection: CanvasProjection = { nodes: state.nodes, edges: state.edges };
    const plan = planCanvasBatch(projection, input.ops);
    const writtenBy = actorReference(input.actor);
    const next = applyPlan(state, plan, writtenBy, input.idempotencyKey);

    await this.room.updateStore((store) => {
      const document = store.get(DOCUMENT_ID) as Record<string, unknown> | null;
      if (document !== null) {
        store.put({
          ...document,
          meta: { ...(document.meta as Record<string, unknown>), [META_FIELD]: next },
        } as never);
      }

      for (const node of next.nodes) store.put(nodeShape(node));
      for (const edge of next.edges) store.put(edgeShape(edge, next.nodes));
    });

    return { revision: `rev-${next.revision}`, applied: plan.length };
  }

  save(): Promise<SaveResult> {
    const state = this.requireState();
    return Promise.resolve({ revision: `rev-${state.revision}` });
  }

  async revoke(): Promise<void> {
    const state = this.requireState();
    if (state.revoked) return;

    await this.room.updateStore((store) => {
      const document = store.get(DOCUMENT_ID) as Record<string, unknown> | null;
      if (document === null) return;

      store.put({
        ...document,
        meta: {
          ...(document.meta as Record<string, unknown>),
          [META_FIELD]: { ...state, revoked: true },
        },
      } as never);
    });
  }

  close(): void {
    this.room.close();
  }
}

function normalizeState(value: unknown): CanvasRoomState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const content = { nodes: raw.nodes, edges: raw.edges };
  if (!isCanvasProjection(content)) return null;

  return {
    nodes: content.nodes,
    edges: content.edges,
    revision: typeof raw.revision === "number" ? raw.revision : 1,
    applied:
      typeof raw.applied === "object" && raw.applied !== null
        ? (raw.applied as Record<string, number>)
        : {},
    revoked: raw.revoked === true,
  };
}

function applyPlan(
  state: CanvasRoomState,
  plan: ReturnType<typeof planCanvasBatch>,
  writtenBy: string,
  idempotencyKey: string,
): CanvasRoomState {
  const nodes = structuredClone(state.nodes);
  const edges = structuredClone(state.edges);

  for (const step of plan) {
    if (step.kind === "add-node") {
      nodes.push({
        id: step.node.id,
        kind: step.node.kind,
        x: step.node.x,
        y: step.node.y,
        text: step.node.text,
        updatedBy: writtenBy,
      });
    } else if (step.kind === "replace-node") {
      const index = nodes.findIndex((node) => node.id === step.nodeId);
      if (index === -1) {
        throw new RoomOwnerError("invalid-ops", `Node ${step.nodeId} does not exist`);
      }
      nodes[index] = {
        id: step.node.id,
        kind: step.node.kind,
        x: step.node.x,
        y: step.node.y,
        text: step.node.text,
        updatedBy: writtenBy,
      };
    } else if (step.kind === "add-edge") {
      edges.push({
        id: step.edge.id,
        from: step.edge.from,
        to: step.edge.to,
        updatedBy: writtenBy,
      });
    } else {
      const index = edges.findIndex((edge) => edge.id === step.edgeId);
      if (index === -1) {
        throw new RoomOwnerError("invalid-ops", `Edge ${step.edgeId} does not exist`);
      }
      edges[index] = {
        id: step.edge.id,
        from: step.edge.from,
        to: step.edge.to,
        updatedBy: writtenBy,
      };
    }
  }

  return {
    nodes,
    edges,
    revision: state.revision + 1,
    applied: { ...state.applied, [idempotencyKey]: state.revision + 1 },
    revoked: false,
  };
}

/**
 * The tldraw record a server-written node becomes. The props are typed by
 * tldraw's own `TLGeoShapeProps`, so a prop tldraw does not have, or a value it
 * would refuse, fails to compile instead of reaching the store.
 */
function nodeShape(node: CanvasNode): TLGeoShape {
  const props: TLGeoShapeProps = {
    geo: "rectangle",
    dash: "draw",
    url: "",
    w: node.kind === "text" ? Math.max(120, (node.text?.length ?? 0) * 8) : 160,
    h: 80,
    growY: 0,
    scale: 1,
    flipX: false,
    flipY: false,
    labelColor: "black",
    color: "black",
    fill: "none",
    size: "m",
    font: "draw",
    align: "middle",
    verticalAlign: "middle",
    richText: toRichText(node.text ?? ""),
  };

  return {
    id: createShapeId(node.id),
    typeName: "shape",
    type: "geo",
    x: node.x,
    y: node.y,
    rotation: 0,
    index: SHAPE_INDEX,
    parentId: CANVAS_PAGE_ID,
    isLocked: false,
    opacity: 1,
    meta: { canvasNodeId: node.id, canvasKind: node.kind },
    props,
  };
}

/** The arrow record a server-written edge becomes, typed by `TLArrowShapeProps`. */
function edgeShape(edge: CanvasEdge, nodes: readonly CanvasNode[]): TLArrowShape {
  const from = nodes.find((node) => node.id === edge.from);
  const to = nodes.find((node) => node.id === edge.to);

  const props: TLArrowShapeProps = {
    kind: "arc",
    labelColor: "black",
    color: "black",
    fill: "none",
    dash: "draw",
    size: "m",
    arrowheadStart: "none",
    arrowheadEnd: "arrow",
    font: "draw",
    start: { x: 0, y: 0 },
    end: { x: (to?.x ?? 0) - (from?.x ?? 0), y: (to?.y ?? 0) - (from?.y ?? 0) },
    bend: 0,
    richText: toRichText(""),
    labelPosition: 0.5,
    scale: 1,
    elbowMidPoint: 0.5,
  };

  return {
    id: createShapeId(edge.id),
    typeName: "shape",
    type: "arrow",
    x: from?.x ?? 0,
    y: from?.y ?? 0,
    rotation: 0,
    index: SHAPE_INDEX,
    parentId: CANVAS_PAGE_ID,
    isLocked: false,
    opacity: 1,
    meta: { canvasEdgeId: edge.id, canvasFrom: edge.from, canvasTo: edge.to },
    props,
  };
}

export function createCanvasRoom({
  db,
  roomId,
  accountId,
  initialContent,
}: {
  db: DatabaseSync;
  roomId: string;
  accountId: string;
  initialContent?: CanvasProjection;
}): CanvasRoom {
  const storage = new SQLiteSyncStorage({ sql: new NodeSqliteWrapper(db) });
  const room = new TLSocketRoom({ storage, schema: createTLSchema() });
  const owner = new TldrawCanvasRoom({ room, roomId, accountId, initialContent });

  return {
    room,
    owner,
    db,
    close() {
      room.close();
      db.close();
    },
  };
}
