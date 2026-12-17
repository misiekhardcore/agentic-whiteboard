import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { ContentOp, RoomRef } from "@v2/contracts";
import type { RoomOwnerFixture } from "@v2/contracts/conformance";
import { describeRoomOwnerContract } from "@v2/contracts/conformance";
import type { CanvasRoomStateStore } from "@v2/db/canvas-room-state";
import { createSqliteCanvasRoomStateStore } from "@v2/db/canvas-room-state";
import { afterAll } from "vitest";

import { createCanvasRoom } from "./canvas-owner";
import { createInMemoryCanvasRoomStateStore } from "./test-support/memory-canvas-room-state";

const cleanups: (() => void)[] = [];

afterAll(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const seedContent = { shapes: [], bindings: [] };

const appliedContent = {
  shapes: [
    {
      id: "shape:card-1",
      typeName: "shape",
      type: "text",
      x: 10,
      y: 20,
      rotation: 0,
      index: "a1",
      parentId: "page:page",
      isLocked: false,
      opacity: 1,
      meta: { canvasWrittenBy: "user:user-1", agentAction: "op-1" },
      props: {
        color: "black",
        size: "m",
        w: 200,
        font: "draw",
        textAlign: "start",
        autoSize: true,
        scale: 1,
        richText: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
        },
      },
    },
  ],
  bindings: [],
};

const applyOps: ContentOp[] = [
  {
    kind: "create",
    payload: { shapes: [{ type: "text", id: "card-1", x: 10, y: 20, text: "Hello" }] },
  },
];

const duplicateOps: ContentOp[] = [
  {
    kind: "create",
    payload: {
      shapes: [
        { type: "text", id: "card-1", text: "One" },
        { type: "text", id: "card-1", text: "Two" },
      ],
    },
  },
];

const invalidOps: ContentOp[] = [{ kind: "add-node", payload: {} }];

function canvasOwnerFixture(store: "sqlite" | "memory"): () => RoomOwnerFixture {
  let roomNumber = 0;

  return () => {
    const roomId = `canvas-conformance-${roomNumber++}`;
    const directory = mkdtempSync(join(tmpdir(), "canvas-owner-"));
    const db = new DatabaseSync(join(directory, "room.db"));
    const state: CanvasRoomStateStore =
      store === "sqlite"
        ? createSqliteCanvasRoomStateStore(db, roomId)
        : createInMemoryCanvasRoomStateStore();

    const created = createCanvasRoom({ db, state, roomId, organizationId: "org-1" });
    cleanups.push(() => {
      created.close();
      rmSync(directory, { recursive: true, force: true });
    });

    const room: RoomRef = created.owner.reference;

    return {
      owner: created.owner,
      room,
      actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
      seedContent,
      applyOps,
      appliedContent,
      duplicateOps,
      invalidOps,
    };
  };
}

describeRoomOwnerContract("the canvas room owner over SQLite", canvasOwnerFixture("sqlite"));
describeRoomOwnerContract("the canvas room owner over memory", canvasOwnerFixture("memory"));
