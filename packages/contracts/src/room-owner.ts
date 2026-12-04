import type { Actor } from "./actor";
import type { CanvasAction } from "./canvas";
import type { RefusalCode } from "./capability";
import type { JsonValue } from "./json";

export type RoomKind = "doc" | "canvas";

/** A content surface scoped to its account. */
export type RoomRef = {
  kind: RoomKind;
  id: string;
  accountId: string;
};

/** A read-only view of a live surface. Never raw CRDT bytes. */
export type Snapshot = {
  room: RoomRef;
  /** Opaque, monotonic per room: compare it, do not parse it. */
  revision: string;
  content: JsonValue;
};

/** One semantic intent, not a whole-document replacement. */
export type ContentOp = {
  kind: string;
  payload: JsonValue;
};

/**
 * Who applies an action. `auto` lets the room decide from its own presence:
 * the open board applies when one is connected, the server otherwise.
 */
export type ApplyMode = "auto" | "server" | "client";

export type ApplyInput = {
  room: RoomRef;
  actor: Actor;
  /**
   * `(runId, call id)` for an agent, a request id for a person. It is recorded
   * in the room with the operation, so a retry applies nothing.
   */
  idempotencyKey: string;
  ops: readonly ContentOp[];
  /** Defaults to `auto`. A person's write is always applied by the server. */
  mode?: ApplyMode;
};

export type ApplyResult = {
  revision: string;
  applied: number;
  mode: "server" | "client";
  /** The records a connected board applies, in `client` mode. */
  action?: CanvasAction;
  /** In `client` mode, the revision the ack must name as the next one. */
  expectedRevision?: number;
};

/** What a room holds after it persisted its state. */
export type SaveResult = {
  revision: string;
};

export type AckResult = { applied: boolean; revision: number };

/**
 * The one way anything reads or writes content. The real implementation is a
 * remote room owner; tests open a real room and call it directly.
 */
export type RoomOwnerPort = {
  snapshot(room: RoomRef): Promise<Snapshot>;
  apply(input: ApplyInput): Promise<ApplyResult>;
  /** Persists the room now, counting any change the debounce has not yet counted. */
  save(room: RoomRef): Promise<SaveResult>;
  revoke(room: RoomRef): Promise<void>;
  /**
   * How many boards are connected to the room right now. A room with no board
   * (a document) or no presence answer reports none, and the server applies.
   */
  presence?(room: RoomRef): Promise<{ boards: number }>;
  /** Confirms the open board applied an action, at the revision it produced. */
  ack?(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult>;
};

/**
 * A room owner refuses in the same words a capability does, so a refusal keeps
 * its code from the room all the way to the model and the interface.
 */
export type RoomOwnerErrorCode = Extract<
  RefusalCode,
  "not-found" | "invalid-input" | "read-only" | "conflict" | "unavailable"
>;

export class RoomOwnerError extends Error {
  readonly code: RoomOwnerErrorCode;

  constructor(code: RoomOwnerErrorCode, message: string) {
    super(message);
    this.name = "RoomOwnerError";
    this.code = code;
  }
}
