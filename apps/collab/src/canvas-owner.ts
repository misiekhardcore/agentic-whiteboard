import type { DatabaseSync } from "node:sqlite";

import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from "@tldraw/sync-core";
import { createBindingId, createShapeId, createTLSchema } from "@tldraw/tlschema";
import type { TLBinding, TLShape } from "@tldraw/tlschema";
import {
  actorReference,
  applyCanvasUpdate,
  canvasBindingName,
  canvasBindings,
  canvasShapeName,
  isCanvasBinding,
  isCanvasContent,
  planCanvasBatch,
  RoomOwnerError,
  sortCanvasBindings,
  sortCanvasShapes,
} from "@v2/contracts";
import type {
  ApplyInput,
  ApplyResult,
  CanvasBinding,
  CanvasContent,
  CanvasShape,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";

export type CanvasRoomState = {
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

export type TldrawCanvasRoomOptions = {
  room: TLSocketRoom;
  roomId: string;
  accountId: string;
  /** Content a fresh room starts from; absent means an empty board. */
  initialContent?: CanvasContent;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The tldraw record a shape becomes. The id and the index are tldraw's own
 * identity types, so the store validates the record against its schema before
 * it commits — a shape whose props tldraw would refuse never lands.
 */
function toRecord(shape: CanvasShape): TLShape {
  return {
    ...shape,
    id: createShapeId(canvasShapeName(shape.id)),
    index: shape.index,
    parentId: shape.parentId,
  } as unknown as TLShape;
}

/**
 * The tldraw record a binding becomes. Bindings carry their own identity, so a
 * binding written by the server is the same record a person's arrow creates.
 */
function toBindingRecord(binding: CanvasBinding): TLBinding {
  return {
    ...binding,
    id: createBindingId(canvasBindingName(binding.id)),
  } as unknown as TLBinding;
}

function fromBindingRecord(record: unknown): CanvasBinding | null {
  if (!isCanvasBinding(record)) return null;
  return record;
}

function fromRecord(record: unknown): CanvasShape | null {
  if (!isRecord(record) || record.typeName !== "shape") return null;
  if (
    typeof record.id !== "string" ||
    typeof record.type !== "string" ||
    typeof record.x !== "number" ||
    typeof record.y !== "number"
  ) {
    return null;
  }

  return {
    id: record.id,
    typeName: "shape",
    type: record.type,
    x: record.x,
    y: record.y,
    rotation: typeof record.rotation === "number" ? record.rotation : 0,
    index: typeof record.index === "string" ? record.index : "a1",
    parentId: typeof record.parentId === "string" ? record.parentId : "page:page",
    isLocked: record.isLocked === true,
    opacity: typeof record.opacity === "number" ? record.opacity : 1,
    meta: isRecord(record.meta) ? (record.meta as CanvasShape["meta"]) : {},
    props: isRecord(record.props) ? (record.props as CanvasShape["props"]) : {},
  };
}

/**
 * A canvas room owner whose content is the shapes in tldraw's own store. There
 * is no second copy of the board: a snapshot reads the records, and an apply
 * writes shape records through `room.updateStore`, so tldraw broadcasts the
 * committed diff to the boards already open on the room.
 */
type CanvasStore = {
  get(id: string): unknown;
  put(record: unknown): void;
  delete(id: string): void;
};

export class TldrawCanvasRoom {
  readonly reference: RoomRef;
  private readonly room: TLSocketRoom;

  constructor(options: TldrawCanvasRoomOptions) {
    this.room = options.room;
    this.reference = { kind: "canvas", id: options.roomId, accountId: options.accountId };
    this.seed(options.initialContent ?? { shapes: [] });
  }

  private seed(content: CanvasContent): void {
    if (this.readState() !== null) return;

    this.room.storage.transaction((txn) => {
      const document = txn.get(DOCUMENT_ID) as Record<string, unknown> | undefined;
      if (document === undefined) return;

      const state: CanvasRoomState = { revision: 1, applied: {}, revoked: false };
      txn.set(DOCUMENT_ID, {
        ...document,
        meta: { ...(document.meta as Record<string, unknown>), [META_FIELD]: state },
      } as never);
      for (const shape of content.shapes) txn.set(shape.id, toRecord(shape));
      for (const binding of canvasBindings(content)) {
        txn.set(binding.id, toBindingRecord(binding));
      }
    });
  }

  readState(): CanvasRoomState | null {
    const snapshot = this.room.getCurrentSnapshot();
    const document = snapshot.documents.find((entry) => entry.state.id === DOCUMENT_ID);
    if (document === undefined) return null;

    const meta = (document.state as { meta?: Record<string, unknown> }).meta ?? {};
    const raw = meta[META_FIELD];
    if (raw === undefined) return null;

    return normalizeState(raw);
  }

  requireState(): CanvasRoomState {
    const state = this.readState();
    if (state === null) {
      throw new RoomOwnerError("room-not-found", "That canvas room has no content.");
    }
    return state;
  }

  /** The board as it is in the store: every shape on the room's page. */
  shapes(): CanvasShape[] {
    const shapes: CanvasShape[] = [];
    for (const entry of this.room.getCurrentSnapshot().documents) {
      const shape = fromRecord(entry.state);
      if (shape !== null) shapes.push(shape);
    }
    return sortCanvasShapes(shapes);
  }

  /** The bindings in the store: the arrow ends attached to their shapes. */
  bindings(): CanvasBinding[] {
    const bindings: CanvasBinding[] = [];
    for (const entry of this.room.getCurrentSnapshot().documents) {
      const binding = fromBindingRecord(entry.state);
      if (binding !== null) bindings.push(binding);
    }
    return sortCanvasBindings(bindings);
  }

  /** The board as content, so callers do not rebuild the projection themselves. */
  content(): CanvasContent {
    return { shapes: this.shapes(), bindings: this.bindings() };
  }

  /** The current revision/lease state, or null when the room has no state yet. */
  state(): CanvasRoomState | null {
    return this.readState();
  }

  /** Run one transaction against the store and persist the resulting state. */
  async transact(
    mutate: (store: CanvasStore, state: CanvasRoomState) => CanvasRoomState | void,
  ): Promise<CanvasRoomState> {
    let next: CanvasRoomState | undefined;
    await this.room.updateStore((store) => {
      const canvasStore = store as unknown as CanvasStore;
      const document = canvasStore.get(DOCUMENT_ID) as Record<string, unknown> | null;
      if (document === null) {
        throw new RoomOwnerError("room-not-found", "That canvas room has no content.");
      }
      const state = normalizeState(
        (document.meta as Record<string, unknown> | undefined)?.[META_FIELD],
      );
      if (state === null) {
        throw new RoomOwnerError("room-not-found", "That canvas room has no content.");
      }
      const result = mutate(canvasStore, state);
      const finalState = result ?? state;
      canvasStore.put({
        ...document,
        meta: { ...(document.meta as Record<string, unknown>), [META_FIELD]: finalState },
      });
      next = finalState;
    });
    if (next === undefined) {
      throw new RoomOwnerError("room-not-found", "That canvas room has no content.");
    }
    return next;
  }

  /** Write the room state onto the document record without changing shapes. */
  private writeState(store: CanvasStore, state: CanvasRoomState): void {
    const document = store.get(DOCUMENT_ID) as Record<string, unknown> | null;
    if (document === null) return;
    store.put({
      ...document,
      meta: { ...(document.meta as Record<string, unknown>), [META_FIELD]: state },
    });
  }

  snapshot(): Promise<Snapshot> {
    const state = this.requireState();
    const content = this.content();

    if (!isCanvasContent(content)) {
      throw new RoomOwnerError("room-not-found", "That canvas room holds no readable shapes.");
    }

    return Promise.resolve({
      room: this.reference,
      revision: `rev-${state.revision}`,
      content,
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

    const content = this.content();
    const writtenBy = actorReference(input.actor);
    const plan = planCanvasBatch(content, input.ops, writtenBy);

    if (plan.length === 0) {
      return { revision: `rev-${state.revision}`, applied: 0 };
    }

    const next: CanvasRoomState = {
      revision: state.revision + 1,
      applied: { ...state.applied, [input.idempotencyKey]: state.revision + 1 },
      revoked: false,
    };

    try {
      await this.transact((store) => {
        const byId = new Map(content.shapes.map((shape) => [shape.id, shape]));

        for (const step of plan) {
          if (step.kind === "create-shape") {
            store.put(toRecord(step.shape));
            continue;
          }

          if (step.kind === "create-binding") {
            store.put(toBindingRecord(step.binding));
            continue;
          }

          if (step.kind === "delete-binding") {
            store.delete(step.bindingId);
            continue;
          }

          if (step.kind === "delete-shape") {
            store.delete(step.shapeId);
            continue;
          }

          const current = byId.get(step.update.id);
          if (current === undefined) {
            throw new RoomOwnerError("invalid-ops", `Shape ${step.update.id} does not exist`);
          }
          store.put(toRecord(applyCanvasUpdate(current, step.update, writtenBy)));
        }

        return next;
      });
    } catch (error) {
      if (error instanceof RoomOwnerError) throw error;
      throw new RoomOwnerError(
        "invalid-ops",
        error instanceof Error ? error.message : "That batch does not fit the canvas.",
      );
    }

    return { revision: `rev-${next.revision}`, applied: plan.length };
  }

  save(): Promise<SaveResult> {
    const state = this.requireState();
    return Promise.resolve({ revision: `rev-${state.revision}` });
  }

  async revoke(): Promise<void> {
    const state = this.requireState();
    if (state.revoked) return;

    await this.transact((_store, current) => ({ ...current, revoked: true }));
  }

  close(): void {
    this.room.close();
  }
}

function normalizeState(value: unknown): CanvasRoomState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  return {
    revision: typeof raw.revision === "number" ? raw.revision : 1,
    applied:
      typeof raw.applied === "object" && raw.applied !== null
        ? (raw.applied as Record<string, number>)
        : {},
    revoked: raw.revoked === true,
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
  initialContent?: CanvasContent;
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
