import type { Actor } from "./actor";
import type { CanvasAction } from "./canvas";
import type { RefusalCode } from "./capability";
import type { JsonValue } from "./json";

export type RoomKind = "doc" | "canvas";

export type RoomRef = {
  kind: RoomKind;
  id: string;
  organizationId: string;
};

export type Snapshot = {
  room: RoomRef;
  revision: string;
  content: JsonValue;
};

export type ContentOp = {
  kind: string;
  payload: JsonValue;
};

export type ApplyMode = "auto" | "server" | "client";

export type ApplyInput = {
  room: RoomRef;
  actor: Actor;
  idempotencyKey: string;
  ops: readonly ContentOp[];
  mode?: ApplyMode;
  proposalId?: string | null;
  approvedByUserId?: string | null;
};

export type ApplyResult = {
  revision: string;
  applied: number;
  mode: "server" | "client";
  action?: CanvasAction;
  expectedRevision?: number;
};

export type SaveResult = {
  revision: string;
};

export type AckResult = { applied: boolean; revision: number };

export type RoomOwnerPort = {
  snapshot(room: RoomRef): Promise<Snapshot>;
  apply(input: ApplyInput): Promise<ApplyResult>;
  save(room: RoomRef): Promise<SaveResult>;
  revoke(room: RoomRef): Promise<void>;
  restore?(room: RoomRef): Promise<void>;
  presence?(room: RoomRef): Promise<{ boards: number }>;
  ack?(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult>;
};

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
