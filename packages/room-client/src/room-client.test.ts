import { createCanvasShape, RoomOwnerError } from "@v2/contracts";
import type { ContentOp, RoomRef } from "@v2/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { createRoomClient } from "./room-client";
import { serviceFromEnvironment } from "./service";

const docRoom: RoomRef = { kind: "doc", id: "doc-1", accountId: "account-1" };
const canvasRoom: RoomRef = { kind: "canvas", id: "workspace-1", accountId: "account-1" };

const docService = { httpUrl: "http://doc:3003", secret: "doc-secret" };
const canvasService = { httpUrl: "http://canvas:3004", secret: "canvas-secret" };

const appendOp: ContentOp = {
  kind: "append-block",
  payload: {
    block: { id: "block-2", kind: "paragraph", level: null, text: "From the server" },
  },
};

const shape = createCanvasShape({ id: "card-1", type: "geo" }, "user:seed");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(respond: () => Response): { calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = [];

  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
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
            },
          ],
        },
      }),
    );

    const snapshot = await client().snapshot(docRoom);

    expect(snapshot.revision).toBe("rev-4");
    expect(snapshot.content).toMatchObject({ blocks: [{ id: "block-1" }] });
    expect(calls[0]?.url).toBe("http://doc:3003/snapshot/doc-1");
    expect((calls[0]?.init?.headers as Record<string, string>).authorization).toBe(
      "Bearer doc-secret",
    );
  });

  it("reads a canvas snapshot from the canvas service and keeps its shapes", async () => {
    const { calls } = stubFetch(() =>
      Response.json({ revision: 2, content: { shapes: [shape], bindings: [] } }),
    );

    const snapshot = await client().snapshot(canvasRoom);

    expect(snapshot.revision).toBe("rev-2");
    expect(snapshot.content).toEqual({ shapes: [shape], bindings: [] });
    expect(calls[0]?.url).toBe("http://canvas:3004/snapshot/workspace-1");
    expect((calls[0]?.init?.headers as Record<string, string>).authorization).toBe(
      "Bearer canvas-secret",
    );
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
      actor: { type: "user", userId: "user-1", accountId: "account-1" },
      idempotencyKey: "op-1",
      ops: [appendOp],
    });

    expect(result).toEqual({ revision: "rev-5", applied: 1 });
    expect(calls[0]?.url).toBe("http://doc:3003/apply/doc-1");
    expect(JSON.parse(calls[0]?.init?.body as string)).toMatchObject({
      idempotencyKey: "op-1",
      ops: [appendOp],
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
    stubFetch(() => Response.json({ error: "bad batch", code: "invalid-ops" }, { status: 400 }));

    await expect(
      client().apply({
        room: docRoom,
        actor: { type: "user", userId: "user-1", accountId: "account-1" },
        idempotencyKey: "op-1",
        ops: [appendOp],
      }),
    ).rejects.toMatchObject({ code: "invalid-ops" } satisfies Partial<RoomOwnerError>);
  });

  it("refuses a room whose service is not configured, and revokes nothing", async () => {
    const { calls } = stubFetch(() => Response.json({}));
    const unconfigured = client({ canvas: false });

    await expect(unconfigured.snapshot(canvasRoom)).rejects.toMatchObject({
      code: "room-not-found",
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
