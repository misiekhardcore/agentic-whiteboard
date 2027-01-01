import { RoomOwnerError } from "@v2/contracts";
import type { CanvasShape, ContentOp, RoomRef } from "@v2/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { createRoomClient } from "./room-client";
import { probeService, serviceFromEnvironment } from "./service";

const docRoom: RoomRef = { kind: "doc", id: "doc-1", organizationId: "org-1" };
const canvasRoom: RoomRef = { kind: "canvas", id: "workspace-1", organizationId: "org-1" };

const docService = { httpUrl: "http://doc:3003", secret: "doc-secret" };
const canvasService = { httpUrl: "http://canvas:3004", secret: "canvas-secret" };

const appendOp: ContentOp = {
  kind: "append-block",
  payload: {
    block: { id: "block-2", kind: "paragraph", level: null, text: "From the server" },
  },
};

const shape: CanvasShape = {
  id: "shape:card-1",
  typeName: "shape",
  type: "geo",
  x: 0,
  y: 0,
  rotation: 0,
  index: "a1",
  parentId: "page:page",
  isLocked: false,
  opacity: 1,
  meta: { canvasWrittenBy: "user:seed" },
  props: { w: 100, h: 100 },
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

function bodyOf(call: { init?: RequestInit } | undefined): unknown {
  const body = call?.init?.body;
  if (typeof body !== "string") throw new Error("The room client sent no JSON body.");
  return JSON.parse(body);
}

function stubFetch(respond: () => Response): { calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = [];

  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: urlOf(input), init });
    return Promise.resolve(respond());
  };

  return { calls };
}

function client(options: { doc?: boolean; canvas?: boolean } = {}) {
  return createRoomClient({
    doc: options.doc === false ? null : docService,
    canvas: options.canvas === false ? null : canvasService,
  });
}

describe("createRoomClient", () => {
  it("reads a document snapshot with the document service credential", async () => {
    const { calls } = stubFetch(() =>
      Response.json({
        revision: 4,
        content: {
          blocks: [
            {
              id: "block-1",
              kind: "paragraph",
              level: null,
              text: "Product brief",
              updatedBy: null,
              mediaId: null,
            },
          ],
        },
      }),
    );

    const snapshot = await client().snapshot(docRoom);

    expect(snapshot.revision).toBe("rev-4");
    expect(snapshot.content).toMatchObject({ blocks: [{ id: "block-1" }] });
    expect(calls[0]?.url).toBe("http://doc:3003/snapshot/doc-1");
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer doc-secret");
  });

  it("reads a canvas snapshot from the canvas service and keeps its shapes", async () => {
    const { calls } = stubFetch(() =>
      Response.json({ revision: 2, content: { shapes: [shape], bindings: [] } }),
    );

    const snapshot = await client().snapshot(canvasRoom);

    expect(snapshot.revision).toBe("rev-2");
    expect(snapshot.content).toEqual({ shapes: [shape], bindings: [] });
    expect(calls[0]?.url).toBe("http://canvas:3004/snapshot/workspace-1");
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer canvas-secret");
  });

  it("does not read a canvas body as document content, or the reverse", async () => {
    stubFetch(() => Response.json({ revision: 2, content: { shapes: [shape], bindings: [] } }));
    const asDoc = await client().snapshot(docRoom);
    expect(asDoc.content).toBeNull();

    stubFetch(() => Response.json({ revision: 2, content: { blocks: [] } }));
    const asCanvas = await client().snapshot(canvasRoom);
    expect(asCanvas.content).toBeNull();
  });

  it("sends the apply batch to the room's own service and maps the result", async () => {
    const { calls } = stubFetch(() => Response.json({ revision: 5, applied: 1 }));

    const result = await client().apply({
      room: docRoom,
      actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
      idempotencyKey: "op-1",
      ops: [appendOp],
    });

    expect(result).toEqual({ revision: "rev-5", applied: 1, mode: "server" });
    expect(calls[0]?.url).toBe("http://doc:3003/apply/doc-1");
    expect(bodyOf(calls[0])).toMatchObject({
      idempotencyKey: "op-1",
      ops: [appendOp],
      mode: "auto",
    });
  });

  it("reads presence and acks through the canvas room", async () => {
    const bodies = [
      Response.json({ boards: 2 }),
      Response.json({ ok: true, applied: true, revision: 3 }),
    ];
    let index = 0;
    const { calls } = stubFetch(() => bodies[index++] ?? Response.json({}));
    const port = client();

    await expect(port.presence(canvasRoom)).resolves.toEqual({ boards: 2 });
    await expect(port.ack(canvasRoom, { actionId: "op-1", revision: 3 })).resolves.toEqual({
      applied: true,
      revision: 3,
    });

    expect(calls.map((call) => call.url)).toEqual([
      "http://canvas:3004/presence/workspace-1",
      "http://canvas:3004/ack/workspace-1",
    ]);
    expect(bodyOf(calls[1])).toEqual({
      actionId: "op-1",
      revision: 3,
    });
  });

  it("saves and revokes through the room's own service", async () => {
    const { calls } = stubFetch(() => Response.json({ revision: 6 }));

    await client().save(canvasRoom);
    await client().revoke(canvasRoom);

    expect(calls.map((call) => call.url)).toEqual([
      "http://canvas:3004/save/workspace-1",
      "http://canvas:3004/revoke/workspace-1",
    ]);
    expect(calls[0]?.init?.method).toBe("POST");
  });

  it("reports a service refusal with the code it was given", async () => {
    stubFetch(() => Response.json({ error: "bad batch", code: "invalid-input" }, { status: 400 }));

    await expect(
      client().apply({
        room: docRoom,
        actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
        idempotencyKey: "op-1",
        ops: [appendOp],
      }),
    ).rejects.toMatchObject({ code: "invalid-input" } satisfies Partial<RoomOwnerError>);
  });

  it("refuses a room whose service is not configured, and revokes nothing", async () => {
    const { calls } = stubFetch(() => Response.json({}));
    const unconfigured = client({ canvas: false });

    await expect(unconfigured.snapshot(canvasRoom)).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(unconfigured.revoke(canvasRoom)).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });
});

describe("serviceFromEnvironment", () => {
  const keys = {
    url: "DOC_SERVICE_URL",
    internalUrl: "DOC_SERVICE_INTERNAL_URL",
    secret: "DOC_SERVICE_SECRET",
  };

  it("needs a secret and an address", () => {
    expect(serviceFromEnvironment({ DOC_SERVICE_URL: "ws://doc:3003" }, keys)).toBeNull();
    expect(serviceFromEnvironment({ DOC_SERVICE_SECRET: "secret" }, keys)).toBeNull();
  });

  it("reads a whitespace-only secret as absent and trims a real one", () => {
    expect(
      serviceFromEnvironment({ DOC_SERVICE_URL: "ws://doc:3003", DOC_SERVICE_SECRET: "  " }, keys),
    ).toBeNull();

    expect(
      serviceFromEnvironment(
        { DOC_SERVICE_URL: "ws://doc:3003", DOC_SERVICE_SECRET: " secret " },
        keys,
      ),
    ).toEqual({ httpUrl: "http://doc:3003", secret: "secret" });
  });

  it("prefers the internal address and falls back to the socket origin", () => {
    expect(
      serviceFromEnvironment(
        {
          DOC_SERVICE_URL: "ws://doc:3003",
          DOC_SERVICE_INTERNAL_URL: "http://doc:3003",
          DOC_SERVICE_SECRET: "secret",
        },
        keys,
      ),
    ).toEqual({ httpUrl: "http://doc:3003", secret: "secret" });

    expect(
      serviceFromEnvironment(
        { DOC_SERVICE_URL: "ws://doc:3003/", DOC_SERVICE_SECRET: "secret" },
        keys,
      ),
    ).toEqual({ httpUrl: "http://doc:3003", secret: "secret" });
  });
});

const actor = {
  memberId: "member-1",
  type: "user" as const,
  userId: "user-1",
  organizationId: "org-1",
};

describe("createRoomClient edge cases", () => {
  it("falls back to the default code when an error body is not JSON", async () => {
    stubFetch(() => new Response("boom", { status: 500 }));

    await expect(
      client().apply({
        room: docRoom,
        actor,
        idempotencyKey: "op-1",
        ops: [appendOp],
      }),
    ).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses a document room whose service is not configured", async () => {
    const unconfigured = client({ doc: false });

    await expect(unconfigured.snapshot(docRoom)).rejects.toMatchObject({ code: "not-found" });
    await expect(
      unconfigured.apply({
        room: docRoom,
        actor,
        idempotencyKey: "op-1",
        ops: [appendOp],
      }),
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("throws when an apply response has no revision or applied count", async () => {
    stubFetch(() => Response.json({}));

    await expect(
      client().apply({
        room: docRoom,
        actor,
        idempotencyKey: "op-1",
        ops: [appendOp],
      }),
    ).rejects.toThrow("The room service returned no apply result.");
  });

  it("throws when a snapshot has no revision", async () => {
    stubFetch(() => Response.json({ content: { blocks: [] } }));

    await expect(client().snapshot(docRoom)).rejects.toThrow(
      "The room service returned no revision.",
    );
  });

  it("restores a room through its service", async () => {
    stubFetch(() => new Response(null, { status: 204 }));

    await expect(client().restore(canvasRoom)).resolves.toBeUndefined();
  });

  it("does nothing when restoring an unconfigured room", async () => {
    const unconfigured = client({ canvas: false });

    await expect(unconfigured.restore(canvasRoom)).resolves.toBeUndefined();
  });
});

describe("probeService", () => {
  it("returns false for a missing service", async () => {
    await expect(probeService(null)).resolves.toBe(false);
  });

  it("returns true when health answers ok", async () => {
    stubFetch(() => Response.json({ ok: true }));

    await expect(probeService({ httpUrl: "http://x", secret: "s" })).resolves.toBe(true);
  });

  it("returns false when health fails or fetch throws", async () => {
    stubFetch(() => Response.json({}, { status: 500 }));
    await expect(probeService({ httpUrl: "http://x", secret: "s" })).resolves.toBe(false);

    globalThis.fetch = () => {
      throw new Error("boom");
    };
    await expect(probeService({ httpUrl: "http://x", secret: "s" })).resolves.toBe(false);
  });
});
