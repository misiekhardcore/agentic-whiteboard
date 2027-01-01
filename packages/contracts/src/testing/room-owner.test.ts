import { describeRoomOwnerContract } from "../conformance/room-owner";
import type { ContentOp, DocProjection, RoomRef } from "../index";

import { createInMemoryRoomOwner } from "./room-owner";

const room: RoomRef = { kind: "doc", id: "doc-1", organizationId: "org-1" };

const seedBlock = {
  id: "block-1",
  kind: "paragraph",
  level: null,
  text: "Product brief",
  updatedBy: null,
  mediaId: null,
};

const seed: DocProjection = { blocks: [seedBlock] };

const applyOps: ContentOp[] = [
  {
    kind: "append-block",
    payload: {
      block: { id: "block-2", kind: "paragraph", level: null, text: "Reviewed brief" },
    },
  },
];

const replace = (text: string): ContentOp => ({
  kind: "replace-block",
  payload: {
    blockId: seedBlock.id,
    block: { id: seedBlock.id, kind: "paragraph", level: null, text },
  },
});

const invalidOps: ContentOp[] = [
  {
    kind: "append-block",
    payload: {
      block: { id: "block-3", kind: "paragraph", level: null, text: "Must not land" },
    },
  },
  {
    kind: "replace-block",
    payload: {
      blockId: "block-missing",
      block: { id: "block-missing", kind: "paragraph", level: null, text: "No target" },
    },
  },
];

describeRoomOwnerContract("the in-memory room owner", () => ({
  owner: createInMemoryRoomOwner({
    rooms: [{ room, content: seed, revision: "rev-1" }],
  }),
  room,
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  seedContent: seed,
  applyOps,
  appliedContent: {
    blocks: [
      seedBlock,
      {
        id: "block-2",
        kind: "paragraph",
        level: null,
        text: "Reviewed brief",
        updatedBy: "user:user-1",
        mediaId: null,
      },
    ],
  },
  duplicateOps: [replace("First write"), replace("Second write")],
  invalidOps,
}));
