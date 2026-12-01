import { describeCanvasRoomOwnerContract } from "../conformance/canvas-room-owner";
import type { CanvasProjection, ContentOp, RoomRef } from "../index";

import { createInMemoryCanvasRoomOwner } from "./canvas-room-owner";

const room: RoomRef = { kind: "canvas", id: "canvas-1", accountId: "account-1" };

const seedNode = {
  id: "node-1",
  kind: "shape",
  x: 0,
  y: 0,
  text: "Start",
  updatedBy: null,
};

const seed: CanvasProjection = { nodes: [seedNode], edges: [] };

const applyOps: ContentOp[] = [
  {
    kind: "add-node",
    payload: {
      node: { id: "node-2", kind: "shape", x: 10, y: 10, text: "End" },
    },
  },
];

const invalidOps: ContentOp[] = [
  {
    kind: "add-node",
    payload: {
      node: { id: "node-3", kind: "shape", x: 20, y: 20, text: "Must not land" },
    },
  },
  {
    kind: "replace-node",
    payload: {
      nodeId: "node-missing",
      node: { id: "node-missing", kind: "shape", x: 0, y: 0, text: null },
    },
  },
];

describeCanvasRoomOwnerContract("the in-memory canvas room owner", () => ({
  owner: createInMemoryCanvasRoomOwner({
    rooms: [{ room, content: seed, revision: "rev-1" }],
  }),
  room,
  actor: { type: "user", userId: "user-1", accountId: "account-1" },
  seedContent: seed,
  applyOps,
  appliedContent: {
    nodes: [
      seedNode,
      {
        id: "node-2",
        kind: "shape",
        x: 10,
        y: 10,
        text: "End",
        updatedBy: "user:user-1",
      },
    ],
    edges: [],
  },
  invalidOps,
}));
