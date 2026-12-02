import { createCanvasShape } from "../canvas-content";
import { describeCanvasRoomOwnerContract } from "../conformance/canvas-room-owner";
import type { CanvasContent, ContentOp, RoomRef } from "../index";

import { createInMemoryCanvasRoomOwner } from "./canvas-room-owner";

const room: RoomRef = { kind: "canvas", id: "canvas-1", accountId: "account-1" };
const actor = "user:user-1";

const seeded = createCanvasShape({ id: "card-1", type: "geo" }, "user:seed");
const seed: CanvasContent = { shapes: [seeded] };

const applyOps: ContentOp[] = [
  {
    kind: "create-shapes",
    payload: { shapes: [createCanvasShape({ id: "card-2", type: "text", x: 240 }, actor)] },
  },
  { kind: "update-shapes", payload: { shapes: [{ id: seeded.id, x: 40 }] } },
];

const repeatedShapeOps: ContentOp[] = [
  {
    kind: "update-shapes",
    payload: {
      shapes: [
        { id: seeded.id, x: 1 },
        { id: seeded.id, x: 2 },
      ],
    },
  },
];

const invalidOps: ContentOp[] = [
  {
    kind: "create-shapes",
    payload: { shapes: [createCanvasShape({ id: "card-3", type: "geo" }, actor)] },
  },
  { kind: "update-shapes", payload: { shapes: [{ id: "shape:missing", x: 0 }] } },
];

describeCanvasRoomOwnerContract("the in-memory canvas room owner", () => ({
  owner: createInMemoryCanvasRoomOwner({
    rooms: [{ room, content: seed, revision: "rev-1" }],
  }),
  room,
  actor: { type: "user", userId: "user-1", accountId: "account-1" },
  seedContent: seed,
  applyOps,
  appliedShapeIds: [seeded.id, "shape:card-2"],
  repeatedShapeOps,
  invalidOps,
}));
