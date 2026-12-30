import { verifyRoomToken } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

type ShareState = {
  workspace: {
    id: string;
    name: string;
    organizationId: string;
    docRoomId: string;
    archived: boolean;
  } | null;
  bytes: Uint8Array;
  referenced: boolean;
};

const state = vi.hoisted<ShareState>(() => ({
  workspace: {
    id: "ws-1",
    name: "Activation",
    organizationId: "org-1",
    docRoomId: "doc-1",
    archived: false,
  },
  bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  referenced: true,
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    shares: {
      resolve: (token: string) => Promise.resolve(token === "live-token" ? state.workspace : null),
    },
    rooms: {
      snapshot: () =>
        Promise.resolve({
          content: {
            blocks: [
              {
                id: "b-1",
                kind: "mediaImage",
                level: null,
                text: "",
                updatedBy: null,
                mediaId: state.referenced ? "media-1" : "media-other",
              },
            ],
          },
        }),
    },
    mediaRows: {
      findById: (id: string) =>
        Promise.resolve(
          id === "media-1"
            ? {
                id,
                organizationId: "org-1",
                contentType: "image/png",
                storageKey: "media-1",
              }
            : null,
        ),
    },
    media: {
      read: () => Promise.resolve({ body: state.bytes.buffer.slice(0), contentType: "image/png" }),
    },
  }),
}));

vi.mock("@/src/server/doc-service", () => ({
  resolveDocService: () => ({ wsUrl: "ws://doc", httpUrl: "http://doc", secret: "s" }),
  probeDocService: () => Promise.resolve(true),
}));

vi.mock("@/src/server/canvas-service", () => ({
  resolveCanvasService: () => ({ wsUrl: "ws://canvas", httpUrl: "http://canvas", secret: "s" }),
}));

import { GET as getCanvasToken } from "../canvas/token/route";
import { GET as getDocToken } from "../doc/token/route";
import { GET as getMedia } from "../media/[id]/route";

beforeEach(() => {
  state.workspace = {
    id: "ws-1",
    name: "Activation",
    organizationId: "org-1",
    docRoomId: "doc-1",
    archived: false,
  };
  state.referenced = true;
});

describe("share token endpoints", () => {
  it("answer 404 for an unknown or revoked token", async () => {
    const missingDoc = await getDocToken(new Request("http://app.test/api/share/gone/doc/token"));
    const missingCanvas = await getCanvasToken(
      new Request("http://app.test/api/share/gone/canvas/token"),
    );
    const missingMedia = await getMedia(
      new Request("http://app.test/api/share/gone/media/media-1"),
    );

    expect(missingDoc.status).toBe(404);
    expect(missingCanvas.status).toBe(404);
    expect(missingMedia.status).toBe(404);
  });

  it("answer 404 when the token names a revoked workspace", async () => {
    state.workspace = null;

    const response = await getDocToken(
      new Request("http://app.test/api/share/live-token/doc/token"),
    );

    expect(response.status).toBe(404);
  });

  it("mint a short-lived read-only token only for the workspace document room", async () => {
    const response = await getDocToken(
      new Request("http://app.test/api/share/live-token/doc/token"),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      url: string;
      token: string;
      documentName: string;
      readOnly: boolean;
    };
    expect(body).toMatchObject({
      url: "ws://doc",
      documentName: "doc-1",
      readOnly: true,
    });
    const claims = verifyRoomToken({
      token: body.token,
      audience: "doc",
      secret: "s",
      now: Date.now(),
    });
    expect(claims).toMatchObject({
      roomId: "doc-1",
      permission: "read",
      readOnly: true,
      userId: "share:ws-1",
      organizationId: "org-1",
    });
  });

  it("mint a read-only canvas token for the shared workspace", async () => {
    const response = await getCanvasToken(
      new Request("http://app.test/api/share/live-token/canvas/token"),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { token: string; readOnly: boolean };
    expect(body.readOnly).toBe(true);
    const claims = verifyRoomToken({
      token: body.token,
      audience: "canvas",
      secret: "s",
      now: Date.now(),
    });
    expect(claims).toMatchObject({ roomId: "ws-1", permission: "read", readOnly: true });
  });

  it("serve media referenced by the shared document", async () => {
    const response = await getMedia(
      new Request("http://app.test/api/share/live-token/media/media-1"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(state.bytes);
  });

  it("refuse media that the shared document does not reference", async () => {
    state.referenced = false;

    const response = await getMedia(
      new Request("http://app.test/api/share/live-token/media/media-1"),
    );

    expect(response.status).toBe(404);
  });
});
