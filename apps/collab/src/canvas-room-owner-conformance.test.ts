import type {
  ApplyInput,
  ApplyResult,
  CanvasProjection,
  ContentOp,
  JsonValue,
  RoomOwnerErrorCode,
  RoomOwnerPort,
  RoomRef,
  Snapshot,
} from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import type { RoomOwnerFixture } from "@v2/contracts/conformance";
import { describeCanvasRoomOwnerContract } from "@v2/contracts/conformance";
import { afterAll, beforeAll } from "vitest";

import { createCanvasService } from "./canvas-service";
import type { CanvasService } from "./canvas-service";
import { canvasMemoryStores } from "./test-support/canvas-memory-stores";

const secret = "canvas-secret";
const stores = canvasMemoryStores();
let service: CanvasService;
let base = "";

beforeAll(async () => {
  service = createCanvasService({ stores, secret, instanceId: "conformance" });
  const port = await service.listen(0);
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await service.destroy();
});

const seedNode = {
  id: "node-1",
  kind: "shape",
  x: 0,
  y: 0,
  text: "Start",
  updatedBy: null,
};

const seedContent: CanvasProjection = { nodes: [seedNode], edges: [] };

function serviceOwner(): RoomOwnerPort {
  const authorization = `Bearer ${secret}`;

  return {
    async snapshot(reference: RoomRef): Promise<Snapshot> {
      const response = await fetch(`${base}/snapshot/${reference.id}`, {
        headers: { authorization },
      });
      if (!response.ok) throw await errorFor(response);

      const body = (await response.json()) as { revision: number; content: JsonValue };
      return { room: reference, revision: `rev-${body.revision}`, content: body.content };
    },

    async apply(input: ApplyInput): Promise<ApplyResult> {
      const response = await fetch(`${base}/apply/${input.room.id}`, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify({
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          ops: input.ops,
        }),
      });
      if (!response.ok) throw await errorFor(response);

      const body = (await response.json()) as { revision: number; applied: number };
      return { revision: `rev-${body.revision}`, applied: body.applied };
    },

    async save(reference: RoomRef): Promise<{ revision: string }> {
      const response = await fetch(`${base}/save/${reference.id}`, {
        method: "POST",
        headers: { authorization },
      });
      if (!response.ok) throw await errorFor(response);

      const body = (await response.json()) as { revision: number };
      return { revision: `rev-${body.revision}` };
    },

    async revoke(reference: RoomRef): Promise<void> {
      const response = await fetch(`${base}/revoke/${reference.id}`, {
        method: "POST",
        headers: { authorization },
      });
      if (!response.ok) throw await errorFor(response);
    },
  };
}

async function errorFor(response: Response): Promise<RoomOwnerError> {
  let code: RoomOwnerErrorCode = "apply-refused";
  try {
    const body = (await response.json()) as { code?: unknown };
    if (
      body.code === "invalid-ops" ||
      body.code === "room-not-found" ||
      body.code === "room-revoked" ||
      body.code === "apply-refused"
    ) {
      code = body.code;
    }
  } catch {
    // ignore
  }
  return new RoomOwnerError(code, `The canvas service answered ${response.status}.`);
}

let fixtureNumber = 0;

describeCanvasRoomOwnerContract("the canvas room owner", () => {
  const room: RoomRef = {
    kind: "canvas",
    id: `canvas-conformance-${fixtureNumber++}`,
    accountId: "account-1",
  };

  stores.rooms.add(room.id);
  stores.state.set(room.id, seedContent);
  stores.revisions.set(room.id, 1);
  stores.applied.set(room.id, new Map());

  const applyOps: ContentOp[] = [
    {
      kind: "add-node",
      payload: {
        node: { id: "node-2", kind: "shape", x: 10, y: 10, text: "Reviewed" },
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

  const fixture: RoomOwnerFixture = {
    owner: serviceOwner(),
    room,
    actor: { type: "user", userId: "user-1", accountId: "account-1" },
    seedContent,
    applyOps,
    appliedContent: {
      nodes: [
        seedNode,
        {
          id: "node-2",
          kind: "shape",
          x: 10,
          y: 10,
          text: "Reviewed",
          updatedBy: "user:user-1",
        },
      ],
      edges: [],
    },
    invalidOps,
  };

  return fixture;
});
